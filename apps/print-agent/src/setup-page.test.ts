import type { AgentConfig, AgentSetupSnapshot, AgentStatus } from "@waitron/print-agent";
import { describe, expect, it, vi } from "vitest";
import { createSetupApp, type SetupDeps } from "./setup-page.js";

const UNCONFIGURED: AgentStatus = { phase: "unconfigured", serverUrl: null, current: null };

function snapshot(overrides: Partial<AgentSetupSnapshot> = {}): AgentSetupSnapshot {
  return {
    status: UNCONFIGURED,
    config: null,
    joined: false,
    outOfTouch: false,
    ...overrides,
  };
}

function deps(overrides: Partial<SetupDeps> = {}): SetupDeps {
  return {
    snapshot: async () => snapshot(),
    configure: async () => true,
    beginNetworkReset: async () => true,
    cancelNetworkReset: async () => true,
    envLocked: false,
    defaultName: "kitchen-pi",
    now: () => 1_000,
    ...overrides,
  };
}

function peer(address?: string): never {
  return {
    incoming: {
      socket: {
        remoteAddress: address,
        remoteFamily: address?.includes(":") === true ? "IPv6" : "IPv4",
        remotePort: 12_345,
      },
    },
  } as never;
}

function request(
  app: ReturnType<typeof createSetupApp>,
  path: string,
  init?: RequestInit,
  address?: string,
): Promise<Response> {
  return Promise.resolve(app.request(path, init, peer(address)));
}

async function refusal(response: Response, words: string) {
  expect(response.status).toBe(409);
  expect(response.headers.get("content-type")).toContain("text/html");
  const html = await response.text();
  expect(html.match(/role="alert"/g)).toHaveLength(1);
  expect(html).toContain(`<span>${words}</span></p>`);
  return html;
}

const RUNNING: AgentStatus = {
  phase: "running",
  serverUrl: "https://box.test",
  current: "https://box.test",
};
const CONFIG: AgentConfig = { serverUrl: "https://box.test", name: "kitchen" };

it("shows the connection prompt and the setup form inside one branded card", async () => {
  const app = createSetupApp(
    deps({
      snapshot: async () =>
        snapshot({ status: { ...RUNNING, phase: "pending", verificationCode: "123456" } }),
    }),
  );
  const html = await (await request(app, "/")).text();
  const card = /<main>\s*<header class="box-page-header">([\s\S]*?)<\/main>/.exec(html)?.[1] ?? "";
  expect(card).toContain("<svg");
  expect(card).toContain('aria-hidden="true"');
  expect(card.match(/<h1>/g)).toHaveLength(1);
  expect(card).toContain("123456");
  expect(card).toContain('action="/setup"');
});

describe("createSetupApp — access states", () => {
  it.each([
    ["unjoined", false, false, "loopback", 200, "serverUrl"],
    ["unjoined", false, false, "network", 200, "serverUrl"],
    ["joined running", true, false, "loopback", 200, "Connected and printing"],
    ["joined running", true, false, "network", 403, "not available on the network"],
    ["joined before first probe", true, false, "loopback", 200, "Checking the venue connection"],
    ["joined before first probe", true, false, "network", 403, "not available on the network"],
    ["joined out of touch", true, true, "loopback", 200, "Join a new network"],
    ["joined out of touch", true, true, "network", 200, "Join a new network"],
  ])(
    "%s (joined=%s, outOfTouch=%s) from %s",
    async (label, joined, outOfTouch, source, expectedStatus, expectedText) => {
      const status = label === "joined running" ? RUNNING : UNCONFIGURED;
      const app = createSetupApp(
        deps({
          snapshot: async () =>
            snapshot({ status, config: joined ? CONFIG : null, joined, outOfTouch }),
        }),
      );
      const response = await request(
        app,
        "/",
        undefined,
        source === "loopback" ? "127.0.0.1" : "192.168.20.5",
      );
      expect(response.status).toBe(expectedStatus);
      expect(await response.text()).toContain(expectedText);
    },
  );

  it.each(["127.0.0.1", "127.2.3.4", "::1", "::ffff:127.2.3.4"])(
    "recognises %s as loopback",
    async (address) => {
      const app = createSetupApp(
        deps({
          snapshot: async () =>
            snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: false }),
        }),
      );
      expect((await request(app, "/", undefined, address)).status).toBe(200);
    },
  );

  it.each(["192.168.20.5", undefined])("fails closed for peer address %s", async (address) => {
    const app = createSetupApp(
      deps({
        snapshot: async () =>
          snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: false }),
      }),
    );
    expect((await request(app, "/", undefined, address)).status).toBe(403);
  });

  it("ignores forwarding headers in both directions", async () => {
    const app = createSetupApp(
      deps({
        snapshot: async () =>
          snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: false }),
      }),
    );
    expect(
      (
        await request(
          app,
          "/",
          { headers: { "x-forwarded-for": "127.0.0.1", forwarded: "for=127.0.0.1" } },
          "192.168.20.5",
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          app,
          "/",
          { headers: { "x-forwarded-for": "192.168.20.5", forwarded: "for=192.168.20.5" } },
          "127.0.0.1",
        )
      ).status,
    ).toBe(200);
  });

  it("reads a fresh setup snapshot for every request", async () => {
    const snapshots = [
      snapshot(),
      snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: false }),
    ];
    const read = vi.fn(async () => snapshots.shift()!);
    const app = createSetupApp(deps({ snapshot: read }));
    expect((await request(app, "/", undefined, "192.168.20.5")).status).toBe(200);
    expect((await request(app, "/", undefined, "192.168.20.5")).status).toBe(403);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("removes the old Bluetooth scan and pair controls and routes", async () => {
    const app = createSetupApp(deps());
    const html = await (await request(app, "/", undefined, "127.0.0.1")).text();
    expect(html).not.toContain("Bluetooth printers");
    expect((await request(app, "/bluetooth/scan", { method: "POST" }, "127.0.0.1")).status).toBe(
      404,
    );
    expect((await request(app, "/bluetooth/pair", { method: "POST" }, "127.0.0.1")).status).toBe(
      404,
    );
  });
});

describe("createSetupApp — rendering", () => {
  it("renders the address form with the default name for an unconfigured agent", async () => {
    const html = await (
      await request(createSetupApp(deps()), "/", undefined, "192.168.20.5")
    ).text();
    expect(html).toContain('name="serverUrl"');
    expect(html).not.toMatch(/<input id="serverUrl"[^>]* aria-invalid="true"/);
    expect(html).toContain('name="name"');
    expect(html).toContain('value="kitchen-pi"');
  });

  it("renders pending and pairing status beside the unjoined form", async () => {
    const pending: AgentStatus = {
      phase: "pending",
      serverUrl: "https://box.test",
      current: "https://box.test",
      verificationCode: "42",
    };
    const pendingHtml = await (
      await request(
        createSetupApp(
          deps({ snapshot: async () => snapshot({ status: pending, config: CONFIG }) }),
        ),
        "/",
        undefined,
        "192.168.20.5",
      )
    ).text();
    expect(pendingHtml).toContain("Waiting to be paired. Number:");
    expect(pendingHtml).toContain(
      "In the dashboard, press Pair next to this agent, then tap this number.",
    );
    expect(pendingHtml).toContain("42");
    expect(pendingHtml).toContain('name="serverUrl"');

    const closed: AgentStatus = {
      phase: "pairing_closed",
      serverUrl: "https://box.test",
      current: "https://box.test",
    };
    const closedHtml = await (
      await request(
        createSetupApp(
          deps({ snapshot: async () => snapshot({ status: closed, config: CONFIG }) }),
        ),
        "/",
        undefined,
        "192.168.20.5",
      )
    ).text();
    expect(closedHtml).toContain("The print agent could not pair. It will keep asking to pair.");
    expect(closedHtml).toContain('name="serverUrl"');
  });

  it("keeps truthful pending and running details", async () => {
    const pending: AgentStatus = {
      phase: "pending",
      serverUrl: "https://box.test",
      current: null,
    };
    const pendingHtml = await (
      await request(
        createSetupApp(
          deps({ snapshot: async () => snapshot({ status: pending, config: CONFIG }) }),
        ),
        "/",
        undefined,
        "127.0.0.1",
      )
    ).text();
    expect(pendingHtml).toContain("Waiting to be paired.");
    expect(pendingHtml).not.toContain("restart to get a fresh code");
    expect(pendingHtml).not.toContain("Number:");

    const running: AgentStatus = {
      ...RUNNING,
      lastJobAt: Date.parse("2026-09-09T10:00:00Z"),
      lastError: "network_tcp printer p1 timed out",
    };
    const runningHtml = await (
      await request(
        createSetupApp(
          deps({
            snapshot: async () =>
              snapshot({ status: running, config: CONFIG, joined: true, outOfTouch: false }),
          }),
        ),
        "/",
        undefined,
        "127.0.0.1",
      )
    ).text();
    expect(runningHtml).toContain("https://box.test");
    expect(runningHtml).toContain("Last job");
    expect(runningHtml).toContain("Last error");
    expect(runningHtml).toContain("network_tcp printer p1 timed out");

    const noJobsHtml = await (
      await request(
        createSetupApp(
          deps({
            snapshot: async () =>
              snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: false }),
          }),
        ),
        "/",
        undefined,
        "127.0.0.1",
      )
    ).text();
    expect(noJobsHtml).toContain("no jobs printed yet");
    expect(noJobsHtml).not.toContain("Last error");
  });

  it("says when pairing has been lost and shows the box address form", async () => {
    const unauthorized: AgentStatus = {
      phase: "unauthorized",
      serverUrl: "https://box.test",
      current: "https://box.test",
    };
    const html = await (
      await request(
        createSetupApp(
          deps({ snapshot: async () => snapshot({ status: unauthorized, config: CONFIG }) }),
        ),
        "/",
        undefined,
        "192.168.20.5",
      )
    ).text();
    expect(html).toContain("<p>This print agent is no longer paired.</p>");
    expect(html).toContain('name="serverUrl"');
    expect(html).toContain('<button type="submit">Save</button>');
    expect(html).not.toContain("restart");
  });

  it("escapes an unreachable error and chooses the current, saved, or generic box label", async () => {
    const render = async (status: AgentStatus): Promise<string> =>
      (
        await request(
          createSetupApp(deps({ snapshot: async () => snapshot({ status, config: CONFIG }) })),
          "/",
          undefined,
          "127.0.0.1",
        )
      ).text();
    expect(
      await render({
        phase: "unreachable",
        serverUrl: "https://saved.test",
        current: "https://live.test",
        lastError: "<script>alert(1)</script>",
      }),
    ).toContain("Can't reach https://live.test right now");
    expect(
      await render({ phase: "unreachable", serverUrl: "https://saved.test", current: null }),
    ).toContain("Can't reach https://saved.test right now");
    const generic = await render({ phase: "unreachable", serverUrl: null, current: null });
    expect(generic).toContain("Can't reach the box right now");
    expect(generic).not.toContain('class="muted"');
    const escaped = await render({
      phase: "unreachable",
      serverUrl: "https://box.test",
      current: null,
      lastError: "<script>alert(1)</script>",
    });
    expect(escaped).toContain("&lt;script&gt;");
    expect(escaped).not.toContain("<script>alert(1)</script>");
  });

  it.each([
    [
      "dbus_unreachable",
      "Bluetooth printers can't be found: the computer's system message bus (D-Bus) refused this agent.",
    ],
    [
      "bluez_not_answering",
      "Bluetooth printers can't be found: the computer's Bluetooth service is not answering.",
    ],
    [
      "no_controller",
      "Bluetooth printers can't be found: this agent can see no Bluetooth adapter.",
    ],
    [
      "failed",
      "Bluetooth printers can't be found: asking the computer's Bluetooth service failed.",
    ],
  ] as const)("says why Bluetooth is unavailable (%s)", async (reason, sentence) => {
    const app = createSetupApp(
      deps({ bluetooth: () => ({ available: false, reason, detail: "<raw detail>" }) }),
    );
    const html = await (await request(app, "/", undefined, "127.0.0.1")).text();
    expect(html).toContain("<h2>Bluetooth</h2>");
    expect(html).toContain(`<p>${sentence}</p>`);
    expect(html).not.toContain("raw detail");
  });

  it.each([
    ["available", () => ({ available: true }) as const],
    ["not yet checked", () => undefined],
  ])("shows no Bluetooth line when Bluetooth is %s", async (_label, bluetooth) => {
    const html = await (
      await request(createSetupApp(deps({ bluetooth })), "/", undefined, "127.0.0.1")
    ).text();
    expect(html).not.toContain("Bluetooth");
  });

  it("shows the Bluetooth line on a joined, out-of-touch page served to the network", async () => {
    const app = createSetupApp(
      deps({
        snapshot: async () =>
          snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: true }),
        bluetooth: () => ({ available: false, reason: "no_controller", detail: "" }),
      }),
    );
    const response = await request(app, "/", undefined, "192.168.20.5");
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Join a new network");
    expect(html).toContain(
      "<p>Bluetooth printers can't be found: this agent can see no Bluetooth adapter.</p>",
    );
  });
});

describe("createSetupApp — mutations", () => {
  const setupRequest: RequestInit = {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "serverUrl=https%3A%2F%2Fbox.test%2Fpath&name=Barra",
  };

  it("normalises and saves setup only while unjoined", async () => {
    const configure = vi.fn(async () => true);
    const app = createSetupApp(deps({ configure }));
    const response = await request(app, "/setup", setupRequest, "192.168.20.5");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(configure).toHaveBeenCalledWith({ serverUrl: "https://box.test", name: "Barra" });
  });

  it("returns focus to an empty box address without a browser prompt or an error sentence", async () => {
    const response = await request(
      createSetupApp(deps()),
      "/setup",
      { method: "POST", body: new URLSearchParams({ serverUrl: "  ", name: "Kitchen & bar" }) },
      "192.168.20.5",
    );
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toMatch(/<form[^>]*action="\/setup"[^>]* novalidate/);
    expect(html).toMatch(/<input id="serverUrl"[^>]* required autofocus aria-invalid="true">/);
    expect(html).toContain('value="Kitchen &amp; bar"');
    expect(html).toMatch(
      /<label for="serverUrl"[^>]*>[^<]+<span class="required" aria-hidden="true">\*<\/span>/,
    );
    expect(html).not.toContain('id="serverUrl-error"');
    expect(html).not.toContain("Enter the box's address, starting with https://");
  });

  it("uses the default name and refuses invalid or file-valued fields", async () => {
    const configure = vi.fn(async () => true);
    const app = createSetupApp(deps({ configure }));
    await request(
      app,
      "/setup",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "serverUrl=https%3A%2F%2Fbox.test&name=",
      },
      "192.168.20.5",
    );
    expect(configure).toHaveBeenCalledWith({ serverUrl: "https://box.test", name: "kitchen-pi" });

    const bad = await request(
      app,
      "/setup",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "serverUrl=ftp%3A%2F%2Fbox.test&name=Barra",
      },
      "192.168.20.5",
    );
    expect(bad.status).toBe(400);
    const invalidAddress = await bad.text();
    expect(invalidAddress).toContain("Enter the box's address, starting with https://");
    expect(invalidAddress).toContain('value="ftp://box.test"');
    expect(invalidAddress).toContain('value="Barra"');

    const malformed = await request(
      app,
      "/setup",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "serverUrl=not-a-url&name=Barra",
      },
      "192.168.20.5",
    );
    expect(malformed.status).toBe(400);

    const form = new FormData();
    form.append("serverUrl", new File(["https://box.test"], "url.txt"));
    form.append("name", "Barra");
    expect(
      (await request(app, "/setup", { method: "POST", body: form }, "192.168.20.5")).status,
    ).toBe(400);
    expect(configure).toHaveBeenCalledTimes(1);

    const fileName = new FormData();
    fileName.append("serverUrl", "https://box.test");
    fileName.append("name", new File(["Barra"], "name.txt"));
    expect(
      (await request(app, "/setup", { method: "POST", body: fileName }, "192.168.20.5")).status,
    ).toBe(303);
    expect(configure).toHaveBeenLastCalledWith({
      serverUrl: "https://box.test",
      name: "kitchen-pi",
    });
  });

  it("keeps the Bluetooth line, after the form, on the invalid-address page", async () => {
    const app = createSetupApp(
      deps({ bluetooth: () => ({ available: false, reason: "no_controller", detail: "" }) }),
    );
    const response = await request(
      app,
      "/setup",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "serverUrl=ftp%3A%2F%2Fbox.test&name=Barra",
      },
      "127.0.0.1",
    );
    expect(response.status).toBe(400);
    const html = await response.text();
    expect(html).toMatch(
      /<input id="serverUrl"[^>]* aria-invalid="true" aria-describedby="([^"]+)"[^>]*>\s*<p id="\1"[^>]*>Enter the box's address, starting with https:\/\/<\/p>/,
    );
    const sentence = "Bluetooth printers can't be found: this agent can see no Bluetooth adapter.";
    expect(html).toContain(`<p>${sentence}</p>`);
    expect(html.indexOf("Enter the box's address, starting with https://")).toBeLessThan(
      html.indexOf(sentence),
    );
  });

  it("returns 405 for an environment-locked unjoined agent and renders the address read-only", async () => {
    const configure = vi.fn(async () => true);
    const app = createSetupApp(
      deps({
        configure,
        envLocked: true,
        snapshot: async () => snapshot({ config: CONFIG }),
      }),
    );
    expect((await request(app, "/setup", setupRequest, "192.168.20.5")).status).toBe(405);
    expect(configure).not.toHaveBeenCalled();
    const html = await (await request(app, "/", undefined, "192.168.20.5")).text();
    expect(html).toContain("https://box.test");
    expect(html).not.toContain(">Save</button>");
  });

  it.each([
    ["127.0.0.1", 409],
    ["192.168.20.5", 403],
  ])("refuses joined setup from %s", async (address, expectedStatus) => {
    const configure = vi.fn(async () => true);
    const app = createSetupApp(
      deps({
        configure,
        snapshot: async () =>
          snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: false }),
      }),
    );
    const response = await request(app, "/setup", setupRequest, address);
    expect(response.status).toBe(expectedStatus);
    if (expectedStatus === 409) {
      const html = await refusal(response, "This print agent has already joined a box.");
      expect(html).toContain('</dl><p class="form-message"');
      expect(html).not.toContain("<form");
    }
    expect(configure).not.toHaveBeenCalled();
  });

  it("returns 409 when approval wins the race after the setup snapshot", async () => {
    const configure = vi.fn(async () => false);
    const read = vi
      .fn(async () => snapshot({ status: RUNNING, joined: true, outOfTouch: true }))
      .mockResolvedValueOnce(snapshot());
    const app = createSetupApp(deps({ configure, snapshot: read }));
    const response = await request(app, "/setup", setupRequest, "192.168.20.5");
    const html = await refusal(response, "This print agent has already joined a box.");
    expect(html).toContain('</dl><p class="form-message"');
    expect(html).toContain('action="/network/reset"');
    expect(html).not.toContain('action="/setup"');
    expect(configure).toHaveBeenCalledOnce();
  });

  it("offers reset only while joined and out of touch, then shows a m:ss countdown and cancel", async () => {
    const beginNetworkReset = vi.fn(async () => true);
    const state = snapshot({
      status: { ...RUNNING, phase: "unreachable" },
      config: CONFIG,
      joined: true,
      outOfTouch: true,
    });
    const app = createSetupApp(
      deps({ snapshot: async () => state, beginNetworkReset, now: () => 2_000 }),
    );
    const offered = await (await request(app, "/", undefined, "192.168.20.5")).text();
    expect(offered).toContain('action="/network/reset"');
    expect(offered).toContain("Join a new network");
    expect(offered).not.toContain('action="/network/reset/cancel"');
    expect((await request(app, "/network/reset", { method: "POST" }, "192.168.20.5")).status).toBe(
      303,
    );
    expect(beginNetworkReset).toHaveBeenCalledOnce();

    state.resetAt = 301_000;
    const countdown = await (await request(app, "/", undefined, "192.168.20.5")).text();
    expect(countdown).toContain("Resetting in 4:59");
    expect(countdown).toContain('action="/network/reset/cancel"><button class="secondary"');
    expect(countdown).not.toContain('action="/network/reset"');
  });

  it("on the venue's spare, explains the wait and offers no network reset", async () => {
    const state = snapshot({
      status: { ...RUNNING, phase: "spare_box", lastError: undefined },
      config: CONFIG,
      joined: true,
      outOfTouch: true,
    });
    const app = createSetupApp(deps({ snapshot: async () => state }));
    const response = await request(app, "/", undefined, "192.168.20.5");
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain(
      "This box is the venue's spare and cannot reach the main box. This agent prints again when it can, or when this box becomes the main box.",
    );
    expect(html).not.toContain("Can't reach");
    expect(html).not.toContain("This agent cannot reach its venue");
    expect(html).not.toContain("Join a new network");
    expect(html).not.toContain('action="/network/reset"');

    // A reset already under way keeps its countdown and its Cancel.
    state.resetAt = 301_000;
    const pending = await (await request(app, "/", undefined, "192.168.20.5")).text();
    expect(pending).toContain("Resetting in");
    expect(pending).toContain('action="/network/reset/cancel"');
  });

  it("keeps the address form when reset is unavailable", async () => {
    const beginNetworkReset = vi.fn(async () => true);
    const unavailable = createSetupApp(deps({ beginNetworkReset }));
    const page = await refusal(
      await request(unavailable, "/network/reset", { method: "POST" }, "192.168.20.5"),
      "A network reset is not available now.",
    );
    expect(page).toMatch(
      /connect this print agent\.<\/p><p class="form-message".*\s*<form method="post" action="\/setup"/,
    );
    expect(beginNetworkReset).not.toHaveBeenCalled();
  });

  it("keeps Reset when a refused reset is still offered", async () => {
    const beginNetworkReset = vi.fn(async () => false);
    const stale = createSetupApp(
      deps({
        beginNetworkReset,
        snapshot: async () =>
          snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: true }),
      }),
    );
    const response = await request(stale, "/network/reset", { method: "POST" }, "192.168.20.5");
    const html = await refusal(response, "Request unsuccessful, please try again.");
    expect(html).toMatch(/role="alert".*<\/p>\s*<form method="post" action="\/network\/reset"/);
    expect(beginNetworkReset).toHaveBeenCalledOnce();
  });

  it("refuses reset on the venue's spare, which the page does not offer", async () => {
    const beginNetworkReset = vi.fn(async () => true);
    const app = createSetupApp(
      deps({
        beginNetworkReset,
        snapshot: async () =>
          snapshot({
            status: { ...RUNNING, phase: "spare_box", lastError: undefined },
            config: CONFIG,
            joined: true,
            outOfTouch: true,
          }),
      }),
    );
    const response = await request(app, "/network/reset", { method: "POST" }, "192.168.20.5");
    const html = await refusal(response, "A network reset is not available now.");
    expect(html).toContain("venue's spare");
    expect(html).not.toContain("<form");
    expect(beginNetworkReset).not.toHaveBeenCalled();
  });

  it("offers Reset when Cancel has no countdown", async () => {
    const cancelNetworkReset = vi.fn(async () => true);
    const noCountdown = createSetupApp(
      deps({
        cancelNetworkReset,
        snapshot: async () =>
          snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: true }),
      }),
    );
    const page = await refusal(
      await request(noCountdown, "/network/reset/cancel", { method: "POST" }, "192.168.20.5"),
      "There is no network reset to cancel.",
    );
    expect(page).toContain('</dl><p class="form-message"');
    expect(page).toContain('action="/network/reset"');
    expect(cancelNetworkReset).not.toHaveBeenCalled();
  });

  it("keeps the countdown and Cancel if cancellation fails", async () => {
    const cancelNetworkReset = vi.fn(async () => true);
    const active = createSetupApp(
      deps({
        cancelNetworkReset,
        snapshot: async () =>
          snapshot({
            status: RUNNING,
            config: CONFIG,
            joined: true,
            outOfTouch: true,
            resetAt: 301_000,
          }),
      }),
    );
    expect(
      (await request(active, "/network/reset/cancel", { method: "POST" }, "192.168.20.5")).status,
    ).toBe(303);

    cancelNetworkReset.mockResolvedValueOnce(false);
    const response = await request(
      active,
      "/network/reset/cancel",
      { method: "POST" },
      "192.168.20.5",
    );
    const html = await refusal(response, "Request unsuccessful, please try again.");
    expect(html).toMatch(
      /Resetting in 5:00.*\s*<p class="form-message".*\s*<form method="post" action="\/network\/reset\/cancel"/,
    );
    expect(cancelNetworkReset).toHaveBeenCalledTimes(2);
  });

  it.each(["/setup", "/network/reset", "/network/reset/cancel"])(
    "hides the page if the agent connects during %s",
    async (url) => {
      const fail = vi.fn(async () => false);
      const read = vi
        .fn(async () => snapshot({ joined: true, status: RUNNING }))
        .mockResolvedValueOnce(
          snapshot({
            joined: url !== "/setup",
            outOfTouch: true,
            ...(url.endsWith("/cancel") ? { resetAt: 301_000 } : {}),
          }),
        );
      const app = createSetupApp(
        deps({
          snapshot: read,
          configure: fail,
          beginNetworkReset: fail,
          cancelNetworkReset: fail,
        }),
      );
      const response = await request(app, url, setupRequest, "192.168.20.5");
      expect(fail).toHaveBeenCalledOnce();
      expect(response.status).toBe(403);
      expect(await response.text()).toBe(
        "This setup page is not available on the network while the print agent is connected.",
      );
    },
  );

  it("keeps the read-only address after a reset loses its countdown", async () => {
    const read = vi
      .fn(async () => snapshot({ config: CONFIG }))
      .mockResolvedValueOnce(snapshot({ joined: true, outOfTouch: true, resetAt: 301_000 }));
    const app = createSetupApp(
      deps({ snapshot: read, envLocked: true, cancelNetworkReset: async () => false }),
    );
    const html = await refusal(
      await request(app, "/network/reset/cancel", { method: "POST" }),
      "There is no network reset to cancel.",
    );
    expect(html).toContain('https://box.test</dd></dl><p class="form-message"');
    expect(html).not.toContain("<form");
  });
});

describe("createSetupApp — GET /status.json", () => {
  it("returns status without a token to loopback and refuses joined network callers", async () => {
    const app = createSetupApp(
      deps({
        snapshot: async () =>
          snapshot({ status: RUNNING, config: CONFIG, joined: true, outOfTouch: false }),
      }),
    );
    const local = await request(app, "/status.json", undefined, "127.0.0.1");
    expect(local.status).toBe(200);
    const body = (await local.json()) as Record<string, unknown>;
    expect(body).toEqual(RUNNING);
    expect(body).not.toHaveProperty("token");
    expect((await request(app, "/status.json", undefined, "192.168.20.5")).status).toBe(403);
  });

  it("adds the Bluetooth side's availability once it has been checked", async () => {
    const unavailable = {
      available: false as const,
      reason: "dbus_unreachable" as const,
      detail: 'assertion "connection != NULL" failed',
    };
    const checked: { bluetooth?: typeof unavailable } = {};
    const app = createSetupApp(deps({ bluetooth: () => checked.bluetooth }));
    expect(
      await (await request(app, "/status.json", undefined, "127.0.0.1")).json(),
    ).not.toHaveProperty("bluetooth");
    checked.bluetooth = unavailable;
    expect(await (await request(app, "/status.json", undefined, "127.0.0.1")).json()).toMatchObject(
      {
        phase: "unconfigured",
        bluetooth: unavailable,
      },
    );
  });
});

describe("createSetupApp — the word for the venue's Waitron machine", () => {
  // The owner's word is "box" (2026-11-22). Weaker than its name: English only, and only the pages
  // the case below lists, not the agent's logs or other output. Attribute values are not read.
  const visibleText = (html: string): string => html.replace(/<[^>]*>/g, " ");
  const page = async (overrides: Partial<SetupDeps>, path = "/", init?: RequestInit) =>
    visibleText(
      await (await request(createSetupApp(deps(overrides)), path, init, "127.0.0.1")).text(),
    );

  it("calls it the box, never the server, on every page it draws", async () => {
    const unreachable: AgentStatus = { phase: "unreachable", serverUrl: null, current: null };
    const unauthorized: AgentStatus = { phase: "unauthorized", serverUrl: null, current: null };
    const pages = [
      await page({}),
      await page({ envLocked: true, snapshot: async () => snapshot({ config: CONFIG }) }),
      await page({ snapshot: async () => snapshot({ status: unreachable, config: CONFIG }) }),
      await page({ snapshot: async () => snapshot({ status: unauthorized, config: CONFIG }) }),
      await page({
        snapshot: async () =>
          snapshot({ status: unreachable, config: CONFIG, joined: true, outOfTouch: true }),
      }),
      await page({ envLocked: true }, "/setup", { method: "POST" }),
      await page({
        snapshot: async () => snapshot({ status: RUNNING, config: CONFIG, joined: true }),
      }),
      await page({
        snapshot: async () =>
          snapshot({
            status: { ...RUNNING, phase: "spare_box", lastError: undefined },
            config: CONFIG,
            joined: true,
            outOfTouch: true,
          }),
      }),
    ];
    expect(pages.filter((text) => /\bservers?\b/i.test(text))).toEqual([]);
  });
});

import { setupPageWords } from "./i18n/setup-page.js";
it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "shows %s setup and refusal copy when offered",
  async (locale) => {
    const app = createSetupApp(deps());
    const response = await app.request(
      "/",
      { headers: { "Accept-Language": locale + ", es;q=0.9" } },
      peer("127.0.0.1"),
    );
    const words = setupPageWords[locale];
    expect(await response.text()).toContain(words.title);
    expect(words).toBeDefined();
    expect(words.addressFixed + words.addressReadOnly).not.toMatch(/contenidor/i);
    const headers = { "Accept-Language": locale + ", es;q=0.9" };

    const form = await (await app.request("/", { headers })).text();
    expect(form).toContain(words.addressPrompt);
    expect(form).toContain(words.save);
    const refused = await app.request("/setup", {
      headers,
      method: "POST",
      body: new URLSearchParams({ serverUrl: "invalid" }),
    });
    expect(refused.status).toBe(400);
    const html = await refused.text();
    expect(html).toContain(`<html lang="${locale}">`);
    expect(html).toContain(words.invalidAddress);
    expect(html).toContain(words.addressLabel);

    expect(words.invalidAddress).toContain("https://");
    expect(words.resetting("1:23")).toContain("1:23");
  },
);

it("previews Basque setup and refusal only when offered", async () => {
  const headers = { "Accept-Language": "eu-ES, es;q=0.9" };
  const app = createSetupApp(deps());
  expect(await (await app.request("/", { headers })).text()).toContain(setupPageWords.es.title);
  vi.resetModules();
  vi.doMock("@waitron/shared", async (original) => {
    const shared = await original<typeof import("@waitron/shared")>();
    return { ...shared, SUPPORTED_LOCALE_CODES: [...shared.SUPPORTED_LOCALE_CODES, "eu-ES"] };
  });
  try {
    const preview = (await import("./setup-page.js")).createSetupApp(deps());
    const form = await (await preview.request("/", { headers })).text();
    expect(form).toContain('<html lang="eu-ES">');
    expect(form).toContain(setupPageWords["eu-ES"].addressPrompt);
    const refused = await preview.request("/setup", {
      headers,
      method: "POST",
      body: new URLSearchParams({ serverUrl: "invalid" }),
    });
    expect(refused.status).toBe(400);
    const html = await refused.text();
    expect(html).toContain(setupPageWords["eu-ES"].invalidAddress);
    expect(html).toContain(setupPageWords["eu-ES"].addressLabel);
  } finally {
    vi.doUnmock("@waitron/shared");
    vi.resetModules();
  }
});
