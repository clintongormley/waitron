import { expect, it } from "vitest";
import {
  customerBookingPath,
  customerOrderPath,
  customerMenuPath,
  parseCustomerMenuPath,
} from "./customer-menu-paths.js";

it.each([
  ["en", "menu"],
  ["es", "carta"],
  ["ca", "carta"],
  ["ca-valencia", "carta"],
  ["gl", "carta"],
  ["eu", "menu"],
])("prints the %s menu address without a language prefix", (language, word) => {
  expect(customerMenuPath(language)).toBe("/" + word);
  expect(customerMenuPath(language, "en")).toBe(`/${word}/en`);
  expect(parseCustomerMenuPath(`/${word}/en`)).toEqual({ address: "en" });
});

it("uses the chosen language's word or the venue's word when there is none", () => {
  expect(customerMenuPath("es", "lunch", "en")).toBe("/en/menu/lunch");
  expect(customerMenuPath("en", "lunch", "gl")).toBe("/gl/carta/lunch");
  expect(customerMenuPath("es", "lunch", "eu")).toBe("/eu/carta/lunch");
  expect(customerMenuPath("en", "lunch", "ca-ES-valencia")).toBe("/ca-ES-valencia/carta/lunch");
});

const id = "e63762b0-da86-4f4e-920b-23de0e97ab33";

it("keeps the language root, list, named menu and dish distinct", () => {
  expect(parseCustomerMenuPath("/")).toEqual({});
  expect(parseCustomerMenuPath("/en")).toEqual({ language: "en" });
  expect(parseCustomerMenuPath("/carta")).toEqual({ list: true });
  expect(parseCustomerMenuPath("/ca-valencia/carta")).toEqual({
    language: "ca-valencia",
    list: true,
  });
  expect(parseCustomerMenuPath("/en/menu/menu")).toEqual({ language: "en", address: "menu" });
  expect(parseCustomerMenuPath(`/fil/menu/en/dish/${id}`)).toEqual({
    language: "fil",
    address: "en",
    dishId: id,
  });
});

it.each([
  "/lunch",
  "/lunch/en",
  "/en/lunch",
  "/menu/",
  "/en/menu/-lunch",
  "/_order/collect",
  "/es//carta",
  "/en/menu/lunch/dish",
  `/menu/lunch/dish/${id}`,
  `/en/menu/lunch/other/${id}`,
  `/en/menu/lunch/dish/${id.toUpperCase()}`,
  "/en/menu/lunch/dish/1",
  `/en/menu/lunch/dish/${id}/`,
])("does not interpret %s as a menu page", (path) => {
  expect(parseCustomerMenuPath(path)).toBeUndefined();
});

it.each([
  ["en", "order"],
  ["es", "pedir"],
  ["ca", "demanar"],
  ["ca-valencia", "demanar"],
  ["gl", "pedir"],
  ["eu", "order"],
])("distinguishes ordering in %s from a menu named for that word", (language, word) => {
  expect(parseCustomerMenuPath("/" + word)).toEqual({ ordering: true });
  expect(parseCustomerMenuPath("/" + language + "/" + word)).toEqual({ language, ordering: true });
  expect(parseCustomerMenuPath("/menu/" + word)).toEqual({ address: word });
  expect(customerOrderPath(language)).toBe("/" + word);
  expect(customerOrderPath("en", language)).toBe("/" + language + "/" + word);
  expect(customerOrderPath("ca", "eu")).toBe("/eu/demanar");
});

it("keeps the collection department when following a printed link or switching language", () => {
  expect(parseCustomerMenuPath("/pedir/deli")).toEqual({ ordering: true, address: "deli" });
  expect(parseCustomerMenuPath("/ca-valencia/demanar/deli")).toEqual({
    language: "ca-valencia",
    ordering: true,
    address: "deli",
  });
  expect(customerOrderPath("es", undefined, "deli")).toBe("/pedir/deli");
  expect(customerOrderPath("es", "ca-valencia", "deli")).toBe("/ca-valencia/demanar/deli");
  expect(parseCustomerMenuPath("/pedir/-deli")).toBeUndefined();
  expect(parseCustomerMenuPath("/pedir/deli/extra")).toBeUndefined();
});

it.each(["en", "es", "ca", "ca-valencia", "gl"])(
  "keeps the booking address apart from menu names in %s",
  (language) => {
    const word = language === "en" ? "book" : "reservar";
    expect(parseCustomerMenuPath("/" + language + "/" + word + "/sol")).toEqual({
      language,
      booking: true,
      address: "sol",
    });
    expect(parseCustomerMenuPath("/" + word)).toEqual({ booking: true });
    expect(parseCustomerMenuPath("/menu/" + word)).toEqual({ address: word });
    expect(parseCustomerMenuPath("/" + word + "/sol/extra")).toBeUndefined();
    expect(parseCustomerMenuPath("/" + word + "/sol-")).toBeUndefined();
    expect(customerBookingPath("en", language, "sol")).toBe("/" + language + "/" + word + "/sol");
    expect(customerBookingPath(language)).toBe("/" + word);
  },
);
