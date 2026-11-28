import { createSocket } from "node:dgram";
import multicastDns from "multicast-dns";
import { afterEach, describe, it, expect, vi } from "vitest";
import { ASK_TIME_LIMIT_MS, MDNS_TTL_SECONDS, type MdnsQuerySocket } from "./box-lookup.js";
import {
  buildMdnsAnswers,
  MDNS_GOODBYE_WAIT_MS,
  startMdnsResponder,
  VENUE_NAME_ASK_INTERVAL_MS,
  VENUE_NAME_ASK_JITTER_MS,
  VENUE_NAME_GIVE_WAY_AFTER_MS,
  watchVenueName,
  type MdnsAnswer,
  type MdnsPeer,
  type MdnsQuestion,
  type MdnsSocket,
  type VenueNameState,
} from "./mdns.js";

type FakeQuery = { id?: number; flags?: number; questions: MdnsQuestion[] };
type From = MdnsPeer;
const FROM_GROUP_PORT: From = { address: "192.168.10.60", port: 5353 };

function fakeSocket() {
  let queryHandler: ((q: FakeQuery, from: From) => void) | undefined;
  let errorHandler: ((err: Error) => void) | undefined;
  const respond = vi.fn();
  const destroy = vi.fn((cb?: () => void) => cb?.());
  // The fake routes BY event so a later `on("error", …)` registration cannot clobber the query
  // handler (the real socket has distinct listeners per event); the cast satisfies the overloaded
  // `MdnsSocket["on"]` from a single broad implementation.
  const socket: MdnsSocket = {
    on: ((event: string, h: (...args: never[]) => void): void => {
      if (event === "error") errorHandler = h as (err: Error) => void;
      else queryHandler = h as (q: FakeQuery, from: From) => void;
    }) as MdnsSocket["on"],
    respond,
    destroy,
  };
  return {
    socket,
    respond,
    destroy,
    query: (q: FakeQuery, from: From = FROM_GROUP_PORT) => queryHandler?.(q, from),
    // Mirrors Node's EventEmitter: an `'error'` with no listener THROWS.
    emitError: (err: Error) => {
      if (errorHandler === undefined) throw err;
      errorHandler(err);
    },
  };
}

describe("mdns", () => {
  it("builds one A answer per address", () => {
    const answers = buildMdnsAnswers("waitron.local", ["192.168.1.5", "10.0.0.9"]);
    expect(answers).toEqual([
      { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" },
      { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "10.0.0.9" },
    ]);
  });

  it.each([
    { devMode: true, httpHost: "0.0.0.0" },
    { devMode: true, httpHost: "192.168.10.101" },
    { devMode: false, httpHost: "127.0.0.1" },
    { devMode: false, httpHost: "127.255.255.254" },
    { devMode: false, httpHost: "::1" },
    { devMode: false, httpHost: "localhost" },
  ])("does not advertise the box name for $httpHost with devMode=$devMode", async (config) => {
    const f = fakeSocket();
    const makeSocket = vi.fn(() => f.socket);
    const log = vi.fn();
    const responder = startMdnsResponder({
      ...config,
      names: () => ["waitron.local"],
      getAddresses: () => ["192.168.10.101"],
      log,
      makeSocket,
    });
    f.query({ questions: [{ name: "waitron.local", type: "A" }] });
    await responder.stop();
    await responder.stop();
    expect(makeSocket).not.toHaveBeenCalled();
    expect(f.respond).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalledWith("info", "mdns.responding", expect.anything());
  });

  it("answers an A query for its hostname with the current addresses", () => {
    const f = fakeSocket();
    startMdnsResponder({
      names: () => ["waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: () => {},
      makeSocket: () => f.socket,
    });
    f.query({ questions: [{ name: "waitron.local", type: "A" }] });
    expect(f.respond).toHaveBeenCalledWith({
      answers: [{ name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" }],
    });
  });

  it("answers an ANY query for its hostname (mDNS ANY asks for every record)", () => {
    const f = fakeSocket();
    startMdnsResponder({
      names: () => ["waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: () => {},
      makeSocket: () => f.socket,
    });
    f.query({ questions: [{ name: "waitron.local", type: "ANY" }] });
    expect(f.respond).toHaveBeenCalledWith({
      answers: [{ name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" }],
    });
  });

  it.each([
    { asked: "IN", answered: true },
    { asked: "ANY", answered: true },
    { asked: "UNKNOWN_32769", answered: true },
    { asked: "UNKNOWN_33023", answered: true },
    { asked: "CH", answered: false },
    { asked: "HS", answered: false },
  ])("answers its name asked in class $asked: $answered", ({ asked, answered }) => {
    const f = fakeSocket();
    startMdnsResponder({
      names: () => ["waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: () => {},
      makeSocket: () => f.socket,
    });
    f.query(
      { id: 7, questions: [{ name: "waitron.local", type: "A", class: asked }] },
      { address: "192.168.10.50", port: 49152 },
    );
    expect(f.respond).toHaveBeenCalledTimes(answered ? 2 : 0);
  });

  it("answers its name asked in any mix of capitals, under its own spelling", () => {
    const f = fakeSocket();
    const at = { addresses: ["192.168.1.5"] };
    const r = startMdnsResponder({
      names: () => ["box-3333.waitron.local", "waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => at.addresses,
      log: () => {},
      makeSocket: () => f.socket,
    });
    r.announce("waitron.local");
    at.addresses = ["192.168.1.6"];
    f.respond.mockClear();
    f.query({ questions: [{ name: "Waitron.LOCAL", type: "A", class: "IN" }] });
    expect(f.respond.mock.calls).toEqual([
      [
        {
          answers: [
            { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.6" },
          ],
        },
      ],
    ]);
    f.respond.mockClear();
    r.withdraw("waitron.local");
    expect(f.respond.mock.calls.map(([response]) => response)).toEqual([
      {
        answers: [
          { name: "waitron.local", type: "A", ttl: 0, data: "192.168.1.5" },
          { name: "waitron.local", type: "A", ttl: 0, data: "192.168.1.6" },
        ],
      },
    ]);
  });

  it("answers each of its names", () => {
    const f = fakeSocket();
    startMdnsResponder({
      names: () => ["box-0a1b.waitron.local", "waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: () => {},
      makeSocket: () => f.socket,
    });
    f.query({ questions: [{ name: "box-0a1b.waitron.local", type: "A" }] });
    f.query({ questions: [{ name: "waitron.local", type: "A" }] });
    expect(f.respond.mock.calls).toEqual([
      [
        {
          answers: [
            {
              name: "box-0a1b.waitron.local",
              type: "A",
              ttl: MDNS_TTL_SECONDS,
              data: "192.168.1.5",
            },
          ],
        },
      ],
      [
        {
          answers: [
            { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" },
          ],
        },
      ],
    ]);
  });

  it("answers every one of its names asked in one query", () => {
    const f = fakeSocket();
    startMdnsResponder({
      names: () => ["box-0a1b.waitron.local", "waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: () => {},
      makeSocket: () => f.socket,
    });
    f.query({
      questions: [
        { name: "box-0a1b.waitron.local", type: "A" },
        { name: "other.local", type: "A" },
        { name: "waitron.local", type: "ANY" },
      ],
    });
    expect(f.respond.mock.calls).toEqual([
      [
        {
          answers: [
            {
              name: "box-0a1b.waitron.local",
              type: "A",
              ttl: MDNS_TTL_SECONDS,
              data: "192.168.1.5",
            },
            { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" },
          ],
        },
      ],
    ]);
  });

  it("stops answering a name dropped from the list on the next query", () => {
    const f = fakeSocket();
    let names = ["box-0a1b.waitron.local", "waitron.local"];
    startMdnsResponder({
      names: () => names,
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: () => {},
      makeSocket: () => f.socket,
    });
    f.query({ questions: [{ name: "waitron.local", type: "A" }] });
    expect(f.respond).toHaveBeenCalledTimes(1);
    names = ["box-0a1b.waitron.local"];
    f.query({ questions: [{ name: "waitron.local", type: "A" }] });
    expect(f.respond).toHaveBeenCalledTimes(1);
    f.query({ questions: [{ name: "box-0a1b.waitron.local", type: "A" }] });
    expect(f.respond).toHaveBeenCalledTimes(2);
  });

  it("a box that is not selling answers its own name and not the venue's", () => {
    const f = fakeSocket();
    const logged: Array<{ event: string; fields?: Record<string, unknown> }> = [];
    startMdnsResponder({
      names: () => ["box-0a1b.waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: (_level, event, fields) => logged.push({ event, fields }),
      makeSocket: () => f.socket,
    });
    f.query({ questions: [{ name: "waitron.local", type: "A" }] });
    expect(f.respond).not.toHaveBeenCalled();
    f.query({ questions: [{ name: "box-0a1b.waitron.local", type: "ANY" }] });
    expect(f.respond).toHaveBeenCalledWith({
      answers: [
        { name: "box-0a1b.waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" },
      ],
    });
    expect(logged).toContainEqual({
      event: "mdns.responding",
      fields: { hostnames: ["box-0a1b.waitron.local"] },
    });
  });

  describe("a one-shot query, asked from the phone's own port", () => {
    const start = (f: ReturnType<typeof fakeSocket>) =>
      startMdnsResponder({
        names: () => ["waitron.local"],
        devMode: false,
        httpHost: "0.0.0.0",
        getAddresses: () => ["192.168.1.5"],
        log: () => {},
        makeSocket: () => f.socket,
      });

    it("is answered to the asking address and port, with its id, question and recursion-desired bit, and a 10-second lifetime", () => {
      const f = fakeSocket();
      start(f);
      f.query(
        {
          id: 4242,
          // Recursion desired, and checking disabled, which a reply does not repeat.
          flags: 0x0110,
          questions: [{ name: "waitron.local", type: "A", class: "IN" }],
        },
        { address: "192.168.10.50", port: 49152 },
      );
      expect(f.respond.mock.calls).toEqual([
        [
          {
            answers: [
              { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" },
            ],
          },
        ],
        [
          {
            id: 4242,
            flags: 0x0100,
            questions: [{ name: "waitron.local", type: "A", class: "IN" }],
            answers: [{ name: "waitron.local", type: "A", ttl: 10, data: "192.168.1.5" }],
          },
          { address: "192.168.10.50", port: 49152 },
        ],
      ]);
    });

    it("repeats every question asked, as asked, and answers with the box's own spelling", () => {
      const f = fakeSocket();
      start(f);
      const questions = [
        { name: "Waitron.LOCAL", type: "A", class: "IN" },
        { name: "waitron.local", type: "A", class: "CH" },
        { name: "other.local", type: "A", class: "IN" },
      ];
      f.query({ id: 7, flags: 0, questions }, { address: "192.168.10.50", port: 49152 });
      const answers = [{ name: "waitron.local", type: "A", ttl: 10, data: "192.168.1.5" }];
      expect(f.respond.mock.calls[1]).toEqual([
        { id: 7, flags: 0, questions, answers },
        { address: "192.168.10.50", port: 49152 },
      ]);
    });

    it("is not sent to a query from port 0, which has no port to answer at", () => {
      const f = fakeSocket();
      start(f);
      f.query(
        { id: 4242, questions: [{ name: "waitron.local", type: "A" }] },
        { address: "192.168.10.50", port: 0 },
      );
      expect(f.respond.mock.calls).toEqual([
        [
          {
            answers: [
              { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" },
            ],
          },
        ],
      ]);
    });

    it("repeats a question asking for a direct answer with its plain class", () => {
      const f = fakeSocket();
      start(f);
      f.query(
        { id: 7, questions: [{ name: "waitron.local", type: "A", class: "UNKNOWN_32769" }] },
        { address: "192.168.10.50", port: 49152 },
      );
      expect(f.respond.mock.calls[1]?.[0]).toMatchObject({
        questions: [{ name: "waitron.local", type: "A", class: "IN" }],
      });
    });

    it("is not sent for a query asked from the mDNS port, which hears the group's answer", () => {
      const f = fakeSocket();
      start(f);
      f.query({ id: 0, questions: [{ name: "waitron.local", type: "A" }] }, FROM_GROUP_PORT);
      f.query(
        { id: 0, questions: [{ name: "waitron.local", type: "A", class: "UNKNOWN_32769" }] },
        FROM_GROUP_PORT,
      );
      const group = [
        {
          answers: [
            { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" },
          ],
        },
      ];
      expect(f.respond.mock.calls).toEqual([group, group]);
    });

    it("reaches the asker through the real multicast-dns socket", async () => {
      const responderSocket = createSocket("udp4");
      await new Promise<void>((resolve) => responderSocket.bind(0, "127.0.0.1", resolve));
      const { port } = responderSocket.address();
      // Bound on loopback and pointed at itself, so the group reply stays on this machine.
      const responder = startMdnsResponder({
        names: () => ["waitron.local"],
        devMode: false,
        httpHost: "0.0.0.0",
        getAddresses: () => ["192.168.1.5"],
        log: () => {},
        makeSocket: () =>
          multicastDns({
            socket: responderSocket,
            port,
            ip: "127.0.0.1",
            bind: false,
            multicast: false,
          }) as MdnsSocket,
      });
      try {
        const askerSocket = createSocket("udp4");
        const asker = multicastDns({
          socket: askerSocket,
          port: 0,
          ip: "127.0.0.1",
          bind: false,
          multicast: false,
        });
        try {
          await new Promise<void>((resolve) => askerSocket.bind(0, "127.0.0.1", resolve));
          type Reply = { id?: number; flags?: number; questions?: unknown; answers?: unknown };
          const ask = (send: () => void) => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const reply = new Promise<Reply>((resolve, reject) => {
              asker.once("response", (packet) => resolve(packet));
              timer = setTimeout(() => reject(new Error("no reply within 2 seconds")), 2_000);
            }).finally(() => clearTimeout(timer));
            send();
            return reply.then(({ id, flags, questions, answers }) => ({
              id,
              flags,
              questions,
              answers,
            }));
          };
          const answers = [
            {
              name: "waitron.local",
              type: "A",
              class: "IN",
              flush: false,
              ttl: 10,
              data: "192.168.1.5",
            },
          ];

          const recursionDesired = await ask(() =>
            asker.query(
              { id: 4242, flags: 0x0100, questions: [{ name: "Waitron.LOCAL", type: "A" }] },
              { address: "127.0.0.1", port },
            ),
          );
          expect(recursionDesired).toEqual({
            id: 4242,
            flags: 0x0500,
            questions: [{ name: "Waitron.LOCAL", type: "A", class: "IN" }],
            answers,
          });

          // multicast-dns cannot send a question's unicast-response bit, so this one is built by hand.
          const unicastResponse = Buffer.concat([
            Buffer.from([0x00, 0x07, 0x00, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]),
            Buffer.from("\x07waitron\x05local\x00", "latin1"),
            Buffer.from([0x00, 0x01, 0x80, 0x01]),
          ]);
          const direct = await ask(() => askerSocket.send(unicastResponse, port, "127.0.0.1"));
          expect(direct).toEqual({
            id: 7,
            flags: 0x0400,
            questions: [{ name: "waitron.local", type: "A", class: "IN" }],
            answers,
          });
        } finally {
          await new Promise<void>((resolve) => asker.destroy(() => resolve()));
        }
      } finally {
        await responder.stop();
      }
    });

    it("gets no reply at all for a name the box does not answer", () => {
      const f = fakeSocket();
      start(f);
      f.query(
        { id: 4242, questions: [{ name: "other.local", type: "A" }] },
        { address: "192.168.10.50", port: 49152 },
      );
      expect(f.respond).not.toHaveBeenCalled();
    });
  });

  it("ignores a query for a different name", () => {
    const f = fakeSocket();
    startMdnsResponder({
      names: () => ["waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: () => {},
      makeSocket: () => f.socket,
    });
    f.query({ questions: [{ name: "other.local", type: "A" }] });
    expect(f.respond).not.toHaveBeenCalled();
  });

  it("does not respond when the box has no addresses", () => {
    const f = fakeSocket();
    startMdnsResponder({
      names: () => ["waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => [],
      log: () => {},
      makeSocket: () => f.socket,
    });
    f.query({ questions: [{ name: "waitron.local", type: "A" }] });
    expect(f.respond).not.toHaveBeenCalled();
  });

  it("stop() destroys the socket once", async () => {
    const f = fakeSocket();
    const r = startMdnsResponder({
      names: () => ["waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: () => {},
      makeSocket: () => f.socket,
    });
    await r.stop();
    await r.stop();
    expect(f.destroy).toHaveBeenCalledTimes(1);
  });

  it("logs a socket error without throwing", () => {
    // A bind/membership failure arrives as an ASYNC `'error'` event, which with no listener kills the
    // box. The box stays reachable by IP without mDNS, so it must be swallowed, not fatal.
    const f = fakeSocket();
    const logged: Array<{ level: string; event: string; fields?: Record<string, unknown> }> = [];
    startMdnsResponder({
      names: () => ["waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: (level, event, fields) => logged.push({ level, event, fields }),
      makeSocket: () => f.socket,
    });
    expect(() => f.emitError(new Error("bind EADDRINUSE 0.0.0.0:5353"))).not.toThrow();
    expect(logged).toContainEqual({
      level: "warn",
      event: "mdns.socket_error",
      fields: { message: "bind EADDRINUSE 0.0.0.0:5353" },
    });
  });

  it("announce sends the name's answers with their lifetime; withdraw sends them with a lifetime of 0", () => {
    const f = fakeSocket();
    const r = startMdnsResponder({
      names: () => ["box-3333.waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5", "10.0.0.9"],
      log: () => {},
      makeSocket: () => f.socket,
    });
    r.announce("waitron.local");
    r.withdraw("waitron.local");
    expect(f.respond.mock.calls.map(([response]) => response)).toEqual([
      {
        answers: [
          { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "192.168.1.5" },
          { name: "waitron.local", type: "A", ttl: MDNS_TTL_SECONDS, data: "10.0.0.9" },
        ],
      },
      {
        answers: [
          { name: "waitron.local", type: "A", ttl: 0, data: "192.168.1.5" },
          { name: "waitron.local", type: "A", ttl: 0, data: "10.0.0.9" },
        ],
      },
    ]);
  });

  it("announce sends nothing without an address, nor once stopped", async () => {
    const f = fakeSocket();
    let addresses: string[] = [];
    const r = startMdnsResponder({
      names: () => ["waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => addresses,
      log: () => {},
      makeSocket: () => f.socket,
    });
    r.announce("waitron.local");
    addresses = ["192.168.1.5"];
    await r.stop();
    r.announce("waitron.local");
    r.withdraw("waitron.local");
    expect(f.respond).not.toHaveBeenCalled();
  });

  it("announce and withdraw send nothing in development mode", () => {
    const f = fakeSocket();
    const makeSocket = vi.fn(() => f.socket);
    const r = startMdnsResponder({
      names: () => ["waitron.local"],
      devMode: true,
      httpHost: "0.0.0.0",
      getAddresses: () => ["192.168.1.5"],
      log: () => {},
      makeSocket,
    });
    r.announce("waitron.local");
    r.withdraw("waitron.local");
    expect(makeSocket).not.toHaveBeenCalled();
    expect(f.respond).not.toHaveBeenCalled();
  });

  /** A responder for the box's own name, whose addresses the test moves through `at.addresses`. */
  function venueResponder(f: ReturnType<typeof fakeSocket>, at: { addresses: string[] }) {
    return startMdnsResponder({
      names: () => ["box-3333.waitron.local", "waitron.local"],
      devMode: false,
      httpHost: "0.0.0.0",
      getAddresses: () => at.addresses,
      log: () => {},
      makeSocket: () => f.socket,
    });
  }
  const sent = (f: ReturnType<typeof fakeSocket>) =>
    f.respond.mock.calls.flatMap(([r]) =>
      (r as { answers: MdnsAnswer[] }).answers.map((a) => `${a.data}/${a.ttl}`),
    );

  it("withdraw says goodbye at every address the name was given at, not at the current ones", () => {
    const f = fakeSocket();
    const at = { addresses: ["192.168.1.5"] };
    const r = venueResponder(f, at);
    r.announce("waitron.local");
    at.addresses = ["192.168.1.6"];
    f.query({ questions: [{ name: "waitron.local", type: "A" }] });
    at.addresses = ["192.168.1.7"];
    f.respond.mockClear();
    r.withdraw("waitron.local");
    expect(sent(f)).toEqual(["192.168.1.5/0", "192.168.1.6/0"]);
    f.respond.mockClear();
    r.withdraw("waitron.local");
    expect(f.respond).not.toHaveBeenCalled();
  });

  it("stop says goodbye for an announced name and closes only once the goodbye is sent", async () => {
    const f = fakeSocket();
    const r = venueResponder(f, { addresses: ["192.168.1.5"] });
    r.announce("waitron.local");
    f.query({ questions: [{ name: "box-3333.waitron.local", type: "A" }] });
    f.respond.mockClear();
    let stopped = false;
    const stopping = r.stop().then(() => {
      stopped = true;
    });
    f.query({ questions: [{ name: "waitron.local", type: "A" }] });
    expect(sent(f)).toEqual(["192.168.1.5/0"]);
    await Promise.resolve();
    expect([stopped, f.destroy.mock.calls.length]).toEqual([false, 0]);
    (f.respond.mock.calls[0]![1] as () => void)();
    await stopping;
    expect(f.destroy).toHaveBeenCalledTimes(1);
  });

  it("stop waits for a goodbye withdraw has started before closing the socket", async () => {
    const f = fakeSocket();
    const r = venueResponder(f, { addresses: ["192.168.1.5"] });
    r.announce("waitron.local");
    f.respond.mockClear();
    r.withdraw("waitron.local");
    const stopping = r.stop();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(f.destroy).not.toHaveBeenCalled();
    (f.respond.mock.calls[0]![1] as () => void)();
    await stopping;
    expect(sent(f)).toEqual(["192.168.1.5/0"]);
    expect(f.destroy).toHaveBeenCalledTimes(1);
  });

  it("stop says nothing for the box's own name or a name already withdrawn", async () => {
    const f = fakeSocket();
    const r = venueResponder(f, { addresses: ["192.168.1.5"] });
    r.announce("waitron.local");
    r.withdraw("waitron.local");
    f.query({ questions: [{ name: "box-3333.waitron.local", type: "A" }] });
    f.respond.mockClear();
    await r.stop();
    expect(f.respond).not.toHaveBeenCalled();
    expect(f.destroy).toHaveBeenCalledTimes(1);
  });

  it("stop closes the socket after a bounded wait when the goodbye's send never finishes", async () => {
    vi.useFakeTimers();
    try {
      const f = fakeSocket();
      const r = venueResponder(f, { addresses: ["192.168.1.5"] });
      r.announce("waitron.local");
      const stopping = r.stop();
      await vi.advanceTimersByTimeAsync(MDNS_GOODBYE_WAIT_MS - 1);
      expect(f.destroy).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await stopping;
      expect(f.destroy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

const OWN = "192.168.10.5";
const OTHER = "192.168.10.9";

/** Each ask opens a socket; whoever is in `answering` answers it, and `fail` makes it error instead. */
function fakeNetwork() {
  const net = {
    answering: [OWN],
    fail: undefined as Error | undefined,
    asks: [] as number[],
    destroys: 0,
  };
  const makeSocket = (): MdnsQuerySocket => {
    const handlers: {
      response?: (r: { answers: { name: string; type: string; data: unknown }[] }) => void;
      error?: (e: Error) => void;
    } = {};
    return {
      on(event: "response" | "error", handler: never) {
        handlers[event] = handler;
      },
      query() {
        net.asks.push(Date.now());
        if (net.fail !== undefined) {
          handlers.error?.(net.fail);
          handlers.error?.(net.fail);
          return;
        }
        const answers = net.answering.map((data) => ({ name: "waitron.local", type: "A", data }));
        handlers.response?.({ answers });
      },
      destroy(cb) {
        net.destroys += 1;
        cb?.();
      },
    };
  };
  return { net, makeSocket };
}

describe("watching who answers the venue's name", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function watch(
    random: () => number,
    answering = [OWN],
    fail?: Error,
    onChange?: (state: VenueNameState) => void,
  ) {
    const { net, makeSocket } = fakeNetwork();
    net.answering = answering;
    net.fail = fail;
    const w = watchVenueName({
      hostname: "waitron.local",
      devMode: false,
      httpHost: "0.0.0.0",
      ownAddresses: () => [OWN],
      random,
      makeSocket,
      onChange,
    });
    return { net, w };
  }

  it("a box in setup mode stops answering the venue's name once another box answers it", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w } = watch(() => 0.5);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(net.asks).toEqual([0]);
    expect(w.names()).toEqual(["waitron.local"]);

    net.answering = [OWN, OTHER];
    expect(w.names()).toEqual(["waitron.local"]);
    await vi.advanceTimersByTimeAsync(35_000 + 2_000);
    expect(net.asks).toEqual([0, 37_000]);
    expect(w.names()).toEqual([]);

    net.answering = [OWN];
    await vi.advanceTimersByTimeAsync(35_000 + 2_000);
    expect(net.asks).toEqual([0, 37_000, 74_000]);
    expect(w.names()).toEqual(["waitron.local"]);
    await w.stop();
  });

  it("a box in setup mode answers nothing while its first ask is in flight, nor after it hears another box", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w } = watch(() => 0, [OWN, OTHER]);
    expect(w.names()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(net.asks).toEqual([0]);
    expect(w.names()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.names()).toEqual([]);
    await w.stop();
  });

  it("a box in setup mode begins answering only when its first ask ends having heard nobody", async () => {
    vi.useFakeTimers({ now: 0 });
    const { w } = watch(() => 0);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(w.names()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.names()).toEqual(["waitron.local"]);
    await w.stop();
  });

  it("a box in setup mode that is answering stops at the end of the next ask that hears another box, and no later", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w } = watch(() => 0.999_9);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(w.names()).toEqual(["waitron.local"]);
    net.answering = [OWN, OTHER];
    // The longest wait: 30 s plus a draw just under the 10 s of jitter, then the 2 s ask.
    await vi.advanceTimersByTimeAsync(30_000 + 9_999);
    expect(net.asks).toEqual([0, 41_999]);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(w.names()).toEqual(["waitron.local"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.names()).toEqual([]);
    await w.stop();
  });

  it("asks again after 30 seconds plus the random delay, drawn afresh each time", async () => {
    vi.useFakeTimers({ now: 0 });
    const draws = [0.7, 0.2];
    const { net, w } = watch(() => draws.shift()!);
    await vi.advanceTimersByTimeAsync(2_000 + 30_000 + 6_999);
    expect(net.asks).toEqual([0]);
    await vi.advanceTimersByTimeAsync(1);
    expect(net.asks).toEqual([0, 39_000]);
    await vi.advanceTimersByTimeAsync(2_000 + 32_000);
    expect(net.asks).toEqual([0, 39_000, 73_000]);
    await vi.advanceTimersByTimeAsync(2_000);
    await w.stop();
  });

  it("asks no more once stopped, and stops only after closing an ask in flight", async () => {
    vi.useFakeTimers({ now: 0 });
    const random = vi.fn(() => 0);
    const { net, w } = watch(random);
    const destroysWhenStopped = w.stop().then(() => net.destroys);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await destroysWhenStopped).toBe(1);
    expect(net.asks).toEqual([0]);
    expect(random).not.toHaveBeenCalled();
  });

  it("a failed ask leaves the box answering nothing until an ask at the usual interval hears nobody", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w } = watch(() => 0, [OWN, OTHER]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(w.names()).toEqual([]);
    net.fail = new Error("bind EADDRINUSE 0.0.0.0:5353");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(net.asks).toEqual([0, 32_000]);
    expect(w.names()).toEqual([]);
    net.fail = undefined;
    net.answering = [OWN];
    await vi.advanceTimersByTimeAsync(30_000 + 1_999);
    expect(net.asks).toEqual([0, 32_000, 62_000]);
    expect(w.names()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(w.names()).toEqual(["waitron.local"]);
    await w.stop();
  });

  it("a box that is answering stops when an ask fails, and a failed first ask answers nothing", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w } = watch(() => 0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(w.names()).toEqual(["waitron.local"]);
    net.fail = new Error("bind EADDRINUSE 0.0.0.0:5353");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(net.asks).toEqual([0, 32_000]);
    expect(w.names()).toEqual([]);
    await w.stop();

    const first = watch(() => 0, [OWN], new Error("bind EADDRINUSE 0.0.0.0:5353"));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(first.net.asks).toEqual([32_000, 62_000]);
    expect(first.w.names()).toEqual([]);
    await first.w.stop();
  });

  it("tells apart another box answering, nobody answering, no answer yet and a failed ask", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w } = watch(() => 0, [OWN, OTHER]);
    expect(w.state()).toBe("not-asked");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(w.state()).toBe("other-box-answers");
    expect(w.names()).toEqual([]);
    net.answering = [OWN];
    await vi.advanceTimersByTimeAsync(32_000);
    expect(w.state()).toBe("no-other-box");
    net.fail = new Error("bind EADDRINUSE 0.0.0.0:5353");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(w.state()).toBe("ask-failed");
    expect(w.names()).toEqual([]);
    net.fail = undefined;
    net.answering = [OWN, OTHER];
    await vi.advanceTimersByTimeAsync(32_000);
    expect(w.state()).toBe("other-box-answers");
    await w.stop();
  });

  it("keeps the other box answering through a failed ask, until an ask hears nobody", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w } = watch(() => 0, [OWN, OTHER]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(w.state()).toBe("other-box-answers");
    net.fail = new Error("bind EADDRINUSE 0.0.0.0:5353");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(w.state()).toBe("other-box-answers");
    expect(w.names()).toEqual([]);
    net.fail = undefined;
    net.answering = [OWN];
    await vi.advanceTimersByTimeAsync(32_000);
    expect(w.state()).toBe("no-other-box");
    expect(w.names()).toEqual(["waitron.local"]);
    await w.stop();
  });

  it("reports each change of state once, and nothing from an ask that stop() cut short", async () => {
    vi.useFakeTimers({ now: 0 });
    const onChange = vi.fn();
    const failure = new Error("bind EADDRINUSE 0.0.0.0:5353");
    const { net, w } = watch(() => 0, [OWN, OTHER], undefined, onChange);
    await vi.advanceTimersByTimeAsync(2_000 + 32_000);
    expect(net.asks).toEqual([0, 32_000]);
    expect(onChange.mock.calls).toEqual([["other-box-answers"]]);

    net.fail = failure;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(net.asks).toEqual([0, 32_000, 64_000]);
    expect(onChange.mock.calls).toEqual([["other-box-answers"]]);

    net.fail = undefined;
    net.answering = [OWN];
    await vi.advanceTimersByTimeAsync(32_000);
    net.fail = failure;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(net.asks).toEqual([0, 32_000, 64_000, 94_000, 126_000]);
    expect(onChange.mock.calls).toEqual([["other-box-answers"], ["no-other-box"], ["ask-failed"]]);

    net.fail = undefined;
    net.answering = [OWN, OTHER];
    await vi.advanceTimersByTimeAsync(31_000);
    expect(net.asks).toEqual([0, 32_000, 64_000, 94_000, 126_000, 156_000]);
    await w.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(onChange.mock.calls).toEqual([["other-box-answers"], ["no-other-box"], ["ask-failed"]]);
    expect(w.state()).toBe("ask-failed");
  });

  it("stop() cuts short an ask nobody answers, and leaves the state as it was", async () => {
    let destroyed = 0;
    const w = watchVenueName({
      hostname: "waitron.local",
      devMode: false,
      httpHost: "0.0.0.0",
      ownAddresses: () => [OWN],
      random: () => 0,
      makeSocket: () => ({
        on() {},
        query() {},
        destroy(cb) {
          destroyed += 1;
          cb?.();
        },
      }),
    });
    const started = Date.now();
    await w.stop();
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(destroyed).toBe(1);
    expect(w.state()).toBe("not-asked");
  });

  it("stays not asked where the responder is off", async () => {
    const w = watchVenueName({
      hostname: "waitron.local",
      devMode: true,
      httpHost: "0.0.0.0",
      random: () => 0,
      makeSocket: vi.fn(),
    });
    expect(w.state()).toBe("not-asked");
    await w.stop();
  });

  it.each([
    { devMode: true, httpHost: "0.0.0.0" },
    { devMode: false, httpHost: "127.0.0.1" },
  ])("asks nothing where the responder is off ($httpHost, devMode=$devMode)", async (config) => {
    const makeSocket = vi.fn();
    const w = watchVenueName({
      hostname: "waitron.local",
      ...config,
      random: () => 0,
      makeSocket,
    });
    expect(makeSocket).not.toHaveBeenCalled();
    await w.stop();
  });
});

describe("a trading box's venue-name watch, which gives way only to a box it keeps hearing", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function tradingWatch(random: () => number, answering: string[]) {
    const { net, makeSocket } = fakeNetwork();
    net.answering = answering;
    const onChange = vi.fn();
    const w = watchVenueName({
      hostname: "waitron.local",
      devMode: false,
      httpHost: "0.0.0.0",
      ownAddresses: () => [OWN],
      random,
      makeSocket,
      onChange,
      giveWayAfterMs: VENUE_NAME_GIVE_WAY_AFTER_MS,
    });
    return { net, w, onChange };
  }

  it("waits out a whole ask of the other box, the longest wait plus two asks, before giving way", () => {
    expect(VENUE_NAME_GIVE_WAY_AFTER_MS).toBe(
      2 * ASK_TIME_LIMIT_MS + VENUE_NAME_ASK_INTERVAL_MS + VENUE_NAME_ASK_JITTER_MS,
    );
  });

  it("gives way at the end of the first ask that starts at least the window after the first one that heard another box", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w, onChange } = tradingWatch(() => 0, [OWN, OTHER]);
    await vi.advanceTimersByTimeAsync(2_000 + 32_000);
    expect(net.asks).toEqual([0, 32_000]);
    expect(w.state()).toBe("not-asked");
    expect(onChange).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(32_000 - 1);
    expect(net.asks).toEqual([0, 32_000, 64_000]);
    expect(w.state()).toBe("not-asked");
    await vi.advanceTimersByTimeAsync(1);
    expect(w.state()).toBe("other-box-answers");
    expect(onChange.mock.calls).toEqual([["other-box-answers"]]);
    await w.stop();
  });

  it("never gives way to a box heard once and then heard by nobody", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w, onChange } = tradingWatch(() => 0, [OWN, OTHER]);
    await vi.advanceTimersByTimeAsync(2_000);
    net.answering = [OWN];
    await vi.advanceTimersByTimeAsync(32_000);
    expect(w.state()).toBe("no-other-box");
    // Heard again: the window starts afresh from this ask, not from the first.
    net.answering = [OWN, OTHER];
    await vi.advanceTimersByTimeAsync(32_000 + 32_000);
    expect(net.asks).toEqual([0, 32_000, 64_000, 96_000]);
    expect(w.state()).toBe("no-other-box");
    expect(onChange.mock.calls).toEqual([["no-other-box"]]);
    await vi.advanceTimersByTimeAsync(32_000);
    expect(w.state()).toBe("other-box-answers");
    await w.stop();
  });

  it("counts a failed ask as neither hearing nor not hearing the other box", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w } = tradingWatch(() => 0, [OWN, OTHER]);
    await vi.advanceTimersByTimeAsync(2_000);
    net.fail = new Error("bind EADDRINUSE 0.0.0.0:5353");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(net.asks).toEqual([0, 32_000]);
    net.fail = undefined;
    await vi.advanceTimersByTimeAsync(32_000);
    expect(net.asks).toEqual([0, 32_000, 62_000]);
    expect(w.state()).toBe("other-box-answers");
    await w.stop();
  });

  it("answers again once an ask hears nobody, and then waits out the window afresh", async () => {
    vi.useFakeTimers({ now: 0 });
    const { net, w, onChange } = tradingWatch(() => 0, [OWN, OTHER]);
    await vi.advanceTimersByTimeAsync(2_000 + 64_000);
    expect(w.state()).toBe("other-box-answers");
    await vi.advanceTimersByTimeAsync(32_000);
    expect(w.state()).toBe("other-box-answers");
    net.answering = [OWN];
    await vi.advanceTimersByTimeAsync(32_000);
    expect(w.state()).toBe("no-other-box");
    net.answering = [OWN, OTHER];
    await vi.advanceTimersByTimeAsync(32_000 + 32_000);
    expect(w.state()).toBe("no-other-box");
    await vi.advanceTimersByTimeAsync(32_000);
    expect(w.state()).toBe("other-box-answers");
    expect(onChange.mock.calls).toEqual([
      ["other-box-answers"],
      ["no-other-box"],
      ["other-box-answers"],
    ]);
    await w.stop();
  });
});

/**
 * Boxes on one simulated network: each runs the real responder and the real watch, every query
 * reaches every responder, and every answer reaches every ask still listening.
 */
function sharedNetwork() {
  type Query = { questions: MdnsQuestion[] };
  type Response = { answers: { name: string; type: string; data: unknown }[] };
  const responders = new Set<(query: Query, from: MdnsPeer) => void>();
  const listening = new Set<(response: Response) => void>();
  let sampled: string[] | undefined;
  const send = (query: Query) => {
    for (const responder of responders) responder(query, { address: "192.168.10.60", port: 5353 });
  };
  const boxes: { stop: () => Promise<void> }[] = [];

  function box(
    address: string,
    opts: { setupMode: boolean; random: () => number; answering?: () => boolean },
  ) {
    const own = `box-${address.split(".").at(-1)}.waitron.local`;
    const watch = watchVenueName({
      hostname: "waitron.local",
      devMode: false,
      httpHost: "0.0.0.0",
      ownAddresses: () => [address],
      random: opts.random,
      ...(opts.setupMode
        ? {}
        : { giveWayAfterMs: VENUE_NAME_GIVE_WAY_AFTER_MS, answering: opts.answering }),
      makeSocket: () => {
        let heard: ((response: Response) => void) | undefined;
        return {
          on: ((event: string, handler: (response: Response) => void) => {
            if (event !== "response") return;
            heard = handler;
            listening.add(handler);
          }) as MdnsQuerySocket["on"],
          query: (query) => queueMicrotask(() => send(query)),
          destroy: (cb) => {
            if (heard !== undefined) listening.delete(heard);
            cb?.();
          },
        };
      },
    });
    const socket: MdnsSocket = {
      on: ((event: string, handler: (query: Query, from: MdnsPeer) => void) => {
        if (event === "query") responders.add(handler);
      }) as MdnsSocket["on"],
      respond: ((response: Response, sent?: unknown) => {
        if (sampled !== undefined) {
          // The test's own look leaves the boxes' asks unaffected.
          for (const a of response.answers) if (a.name === "waitron.local") sampled.push(address);
        } else for (const hear of listening) hear(response);
        if (typeof sent === "function") (sent as () => void)();
      }) as MdnsSocket["respond"],
      destroy: (cb) => cb?.(),
    };
    const responder = startMdnsResponder({
      devMode: false,
      httpHost: "0.0.0.0",
      names: opts.setupMode
        ? watch.names
        : () =>
            watch.state() === "other-box-answers" || opts.answering?.() === false
              ? [own]
              : [own, "waitron.local"],
      getAddresses: () => [address],
      log: () => {},
      makeSocket: () => socket,
    });
    boxes.push({
      stop: async () => {
        await watch.stop();
        await responder.stop();
      },
    });
  }

  /** The boxes that answer `waitron.local` now. */
  function answering(): string[] {
    sampled = [];
    send({ questions: [{ name: "waitron.local", type: "A" }] });
    const found = sampled.sort();
    sampled = undefined;
    return found;
  }

  return { box, answering, stop: () => Promise.all(boxes.map((b) => b.stop())) };
}

describe("two boxes on one network and the venue's name", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Who answers at each whole second from now until `untilMs`, keyed by the second. */
  async function sampleEverySecond(lan: ReturnType<typeof sharedNetwork>, untilMs: number) {
    const seen = new Map<number, string[]>();
    while (Date.now() <= untilMs) {
      seen.set(Date.now() / 1_000, lan.answering());
      await vi.advanceTimersByTimeAsync(1_000);
    }
    return seen;
  }

  it("a trading box starting beside a box in setup mode keeps the name, and the setup box goes quiet at its next ask", async () => {
    vi.useFakeTimers({ now: 0 });
    const lan = sharedNetwork();
    const SETUP = "192.168.10.10";
    const TRADING = "192.168.10.20";
    // The setup box waits as long as it can between asks: 0, 41.999 s and 83.998 s.
    lan.box(SETUP, { setupMode: true, random: () => 0.999_9 });
    await vi.advanceTimersByTimeAsync(44_000);
    expect(lan.answering()).toEqual([SETUP]);
    // Started just after the setup box's second ask ended; its own asks fall at 44 s, then just
    // before the setup box's third.
    lan.box(TRADING, { setupMode: false, random: () => 0.79 });
    const seen = await sampleEverySecond(lan, 400_000);
    for (const [second, boxes] of seen) {
      if (second <= 85) expect({ second, boxes }).toEqual({ second, boxes: [SETUP, TRADING] });
      else expect({ second, boxes }).toEqual({ second, boxes: [TRADING] });
    }
    await lan.stop();
  });

  it("a trading box that answered nothing for a while beside a box in setup mode still takes the name once it answers", async () => {
    vi.useFakeTimers({ now: 0 });
    const lan = sharedNetwork();
    const SETUP = "192.168.10.10";
    const TRADING = "192.168.10.20";
    // The setup box asks at 0, 41.999, 83.998 and 125.997 s.
    lan.box(SETUP, { setupMode: true, random: () => 0.999_9 });
    await vi.advanceTimersByTimeAsync(10_000);
    // Paused, say, until 110 s; its asks at 10, 47 and 84 s hear the setup box all the same.
    lan.box(TRADING, {
      setupMode: false,
      random: () => 0.5,
      answering: () => Date.now() >= 110_000,
    });
    const seen = await sampleEverySecond(lan, 500_000);
    for (const [second, boxes] of seen) {
      const expected = second < 110 ? [SETUP] : second < 128 ? [SETUP, TRADING] : [TRADING];
      expect({ second, boxes }).toEqual({ second, boxes: expected });
    }
    await lan.stop();
  });

  it("a trading box that stops answering after hearing a box in setup mode starts its window again once it answers", async () => {
    vi.useFakeTimers({ now: 0 });
    const lan = sharedNetwork();
    const SETUP = "192.168.10.10";
    const TRADING = "192.168.10.20";
    // The setup box asks at 0, 41.999, 83.998, 125.997, 167.996 and 209.995 s.
    lan.box(SETUP, { setupMode: true, random: () => 0.999_9 });
    await vi.advanceTimersByTimeAsync(44_000);
    // Its ask at 44 s hears the setup box while it answers; those at 81, 118, 155 and 192 s are
    // made while it does not.
    lan.box(TRADING, {
      setupMode: false,
      random: () => 0.5,
      answering: () => Date.now() < 50_000 || Date.now() >= 200_000,
    });
    const seen = await sampleEverySecond(lan, 500_000);
    for (const [second, boxes] of seen) {
      const expected =
        second < 50 || (second >= 200 && second < 212)
          ? [SETUP, TRADING]
          : second < 200
            ? [SETUP]
            : [TRADING];
      expect({ second, boxes }).toEqual({ second, boxes: expected });
    }
    await lan.stop();
  });

  it("of two trading boxes starting together whose asks fall at different times, one always answers and after the window only one does", async () => {
    vi.useFakeTimers({ now: 0 });
    const lan = sharedNetwork();
    const A = "192.168.10.10";
    const B = "192.168.10.20";
    // A asks at 0, 32, 64 s…; B at 0, 37, 74 s…
    lan.box(A, { setupMode: false, random: () => 0 });
    lan.box(B, { setupMode: false, random: () => 0.5 });
    const seen = await sampleEverySecond(lan, 400_000);
    for (const [second, boxes] of seen) {
      expect({ second, none: boxes.length === 0 }).toEqual({ second, none: false });
      if (second >= 66) expect({ second, boxes }).toEqual({ second, boxes: [B] });
    }
    await lan.stop();
  });
});
