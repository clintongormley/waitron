import { expect, it, onTestFinished } from "vitest";
import { LitElement } from "lit";
import { UrlStateController } from "./url-state.js";

import { ItemAddress } from "./item-address.js";

class AddressHost extends LitElement {}
customElements.define("test-item-address-host", AddressHost);

it("only clears the matching item on its own list", async () => {
  const before = location.href;
  const host = new AddressHost();
  onTestFinished(() => {
    host.remove();
    history.replaceState(null, "", before);
  });
  const url = new UrlStateController(host, () => {}, {
    basePath: "",
    primary: "dashboard",
    children: { staff: { person: "person" } },
  });
  const address = new ItemAddress(url, "staff", "person");
  history.replaceState(null, "", "/staff/person/ada");
  document.body.append(host);
  expect(address.id).toBe("ada");
  await address.clear("sam");
  expect(location.pathname).toBe("/staff/person/ada");
  await address.clear("ada");
  expect(location.pathname).toBe("/staff");
  await url.write({ dashboard: "menus" }, true);
  expect(address.onList).toBe(false);
});
