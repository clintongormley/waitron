import { afterEach, beforeEach, expect, it } from "vitest";
import { html, LitElement } from "lit";

import { applyTokens } from "@waitron/ui";
import { SetupApi, type ProvisionBody } from "../api/client.js";
import { FirstSetupSession, FIRST_SETUP_SESSION_KEY } from "../first-setup-session.js";
import * as words from "../i18n/initial-setup-strings.js";
import "./initial-setup-screen.js";

const venue = {
  country: "ES",
  taxId: "B12345674",
  legalName: "Olivo",
  taxpayerDomicile: "Madrid",
  fiscalTerritory: "ES-common",
  admin: {
    displayName: "Elena",
    email: "elena@example.test",
    password: "admin password",
    pin: "1357",
  },
} as ProvisionBody["venue"];
const state = {
  attemptId: "bd185bdc-b7dd-4abb-991a-a9c3d613d38e",
  nodeId: "75544019-26d4-4448-91b0-e803a12f7610",
  administratorId: "c67ebebf-632b-4481-9b83-f78cb7ece82f",
  revision: 1,
  ownerGeneration: 1,
  status: "claimed",
  consumptionIntent: false,
  environment: "production",
  venue: { ...venue, admin: { displayName: "Elena", email: "elena@example.test" } },
  modules: [{ module: "example-module", version: "1" }],
};
const hosts: HTMLElement[] = [];
const sessions: FirstSetupSession[] = [];
beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(async () => {
  hosts.splice(0).forEach((host) => host.remove());
  for (const session of sessions.splice(0)) await session.dispose();
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
});
async function mount(handler?: (path: string, body: unknown) => Response | Promise<Response>) {
  const requests: { path: string; body: unknown }[] = [];
  const api = new SetupApi("", async (url, init) => {
    const path = String(url),
      body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    requests.push({ path, body });
    if (path.endsWith("/claim"))
      return Response.json({ state, capability: "A".repeat(43), ownerGeneration: 1 });
    return handler?.(path, body) ?? Response.json({ state });
  });
  const session = new FirstSetupSession(api);
  sessions.push(session);
  await session.open();
  await session.claim(venue);
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  applyTokens(host);
  const el = document.createElement("setup-initial-setup-screen");
  el.session = session;
  host.append(el);
  await el.updateComplete;
  return { el, session, requests, host };
}
class ExampleScreen extends LitElement {
  override render() {
    return html`<p>Example setup</p>`;
  }
}
customElements.define("test-example-initial-setup", ExampleScreen);

it("mounts only a server-selected module and omits the separate Review button", async () => {
  const { el } = await mount();
  el.offerings = [{ module: "example-module", version: "1" }];
  el.contributions = [
    {
      module: "example-module",
      create() {
        return document.createElement("test-example-initial-setup");
      },
    },
  ];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("test-example-initial-setup")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=next]")).toBeNull();
  let failed = false;
  el.flow = {
    beforeSelection: async () => true,
    ready() {},
    selectionFailed() {
      failed = true;
    },
  };
  el.offerings = [{ module: "not-installed", version: "1" }];
  await el.updateComplete;
  expect(failed).toBe(true);
  expect(el.shadowRoot!.querySelector("test-example-initial-setup")).toBeNull();
  expect(el.shadowRoot!.querySelector('[role="alert"]')?.textContent).toBe(
    "This setup page couldn't be loaded. Reload this page to try again.",
  );
});
it("refuses a public request that omits the selected module", async () => {
  let actions: import("@waitron/module/src/setup-contract.js").InitialSetupActions | undefined;
  const { el } = await mount(() => Response.json({ attemptId: state.attemptId, modules: [] }));
  el.offerings = [{ module: "example-module", version: "1" }];
  el.contributions = [
    {
      module: "example-module",
      create(context) {
        actions = context.api;
        return document.createElement("test-example-initial-setup");
      },
    },
  ];
  await el.updateComplete;
  await expect(actions!.request()).rejects.toMatchObject({ code: "setup.attempt_conflict" });
  expect(el.shadowRoot!.querySelector("[data-test=next]")).toBeNull();
});
async function mountExample(handler?: (path: string, body: unknown) => Response) {
  let actions: import("@waitron/module/src/setup-contract.js").InitialSetupActions | undefined;
  const mounted = await mount(handler);
  mounted.el.offerings = [{ module: "example-module", version: "1" }];
  mounted.el.contributions = [
    {
      module: "example-module",
      create(context) {
        actions = context.api;
        return document.createElement("test-example-initial-setup");
      },
    },
  ];
  await mounted.el.updateComplete;
  return { ...mounted, actions: actions! };
}
it("sends the module's independent enrolment under its own module name", async () => {
  const { actions, requests } = await mountExample();
  await actions.enrol({ publicKey: "independent-key" }, "compared-fingerprint");
  expect(requests.slice(1)).toEqual([
    {
      path: "/setup-api/first-setup/enrol",
      body: {
        module: "example-module",
        publicKey: { publicKey: "independent-key" },
        comparison: "compared-fingerprint",
      },
    },
  ]);
});
it("refuses a module action after its screen is removed, before sending anything", async () => {
  const { el, actions, requests } = await mountExample();
  el.remove();
  await expect(actions.preparation!({ action: "clock-challenge" })).rejects.toMatchObject({
    code: "setup.attempt_conflict",
  });
  expect(requests.map(({ path }) => path)).toEqual(["/setup-api/first-setup/claim"]);
});
it("refuses separate activation without sending a confirmation", async () => {
  const { actions, requests } = await mountExample();
  await expect(actions.confirm({})).rejects.toMatchObject({ code: "setup.attempt_conflict" });
  expect(requests.map(({ path }) => path)).toEqual(["/setup-api/first-setup/claim"]);
});

it("updates the missing module warning when the operator switches language", async () => {
  const { el } = await mount();
  const warning = async (locale: string) => {
    el.locale = locale;
    await el.updateComplete;
    return el.shadowRoot!.querySelector('[role="alert"]')!.textContent.trim();
  };
  const expected = {
    "en-GB": words.initialSetupStrings.en.unavailable,
    "es-ES": words.initialSetupStrings.es.unavailable,
    "ca-ES": words.initialSetupCa.unavailable,
    "ca-ES-valencia": words.initialSetupValencia.unavailable,
  };
  for (const [locale, text] of Object.entries(expected)) expect(await warning(locale)).toBe(text);
  const galician = await warning("gl-ES");
  expect(galician).not.toBe("");
  expect(Object.values(expected)).not.toContain(galician);
});
