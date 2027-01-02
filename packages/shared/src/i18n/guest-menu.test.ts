import { expect, it } from "vitest";
import { guestMenuWords, reportContentUrl } from "./guest-menu.js";
it.each([
  ["es-MX", "en", "es", "Trigo"],
  ["ca-ES-valencia", "en", "ca", "Blat"],
  ["gl", "en", "gl", "Trigo"],
  ["de", "es", "es", "Trigo"],
  ["de", "fr", "en", "Wheat"],
])(
  "selects a complete wording bundle for %s, default %s",
  (requested, fallback, language, wheat) => {
    const result = guestMenuWords(requested, fallback);
    expect(result.language).toBe(language);
    expect(result.text.wheat).toBe(wheat);
    expect(result.text["pay.clock.unconfirmed"]).toContain(
      { en: "clock", es: "reloj", ca: "rellotge", gl: "reloxo" }[language]!,
    );
    expect(result.text["pay.clock.unusable"]).toBeTruthy();
    expect(result.text["pay.adjustment.no_longer_applies"]).toBeTruthy();
    expect(result.text.orderCollected).toBeTruthy();
    expect(result.text.orderCollected).not.toBe(result.text.orderReady);
    expect(result.text.nuts).toBeTruthy();
    expect(result.text.keyLanguage).toContain(
      language === "en"
        ? "English"
        : language === "es"
          ? "español"
          : language === "ca"
            ? "català"
            : "galego",
    );
    expect(Object.values(result.text).every(Boolean)).toBe(true);
  },
);

it("uses the first phone language with a registered wording bundle", () => {
  expect(guestMenuWords(["fr", "gl-ES"], "es")).toMatchObject({
    language: "gl",
    text: { unavailable: "Carta non dispoñible" },
  });
});

it.each([
  ["en", "No dishes match your search."],
  ["es", "Ningún plato coincide con tu búsqueda."],
  ["ca", "Cap plat coincideix amb la teva cerca."],
  ["gl", "Ningún prato coincide coa túa busca."],
])("gives a one-sentence empty search status in %s", (language, status) => {
  expect(guestMenuWords(language, "en").text.noDishes).toBe(status);
});

it.each([
  ["es", "Te hemos devuelto {price}", "Te devolveremos {price}."],
  ["ca", "T’hem retornat {price}", "Et tornarem {price}."],
  ["gl", "Xa che devolvemos {price}", "Devolverémosche {price}."],
])("distinguishes a completed refund from a promised one in %s", (language, done, promised) => {
  const { text } = guestMenuWords(language, "en");
  expect(text.restaurantReturned).toBe(done);
  expect(text.restaurantWillReturn).toBe(promised);
});

it("keeps the venue's allergy warning for guests requesting Basque", () => {
  const menu = guestMenuWords("eu-ES", "es");
  expect(menu.language).toBe("es");
  expect(menu.text.allergens).toBe("Alérgenos");
  expect(menu.text.askAboutAllergens).toBe(
    "Los iconos muestran los alérgenos declarados. La ausencia de iconos no significa que no haya alérgenos. Informa al personal de tus alergias.",
  );
});

it.each([
  ["en-GB", "Report illegal content", "en"],
  ["es-MX", "Denunciar contenido ilegal", "es"],
  ["ca-ES", "Denuncia contingut il·legal", "es"],
  ["ca-ES-valencia", "Denuncia contingut il·legal", "es"],
  ["gl", "Denunciar contido ilegal", "es"],
  ["de", "Report illegal content", "en"],
])(
  "words the report link in %s and opens Cloud's page in a language it has",
  (language, words, lang) => {
    expect(guestMenuWords(language, "en").text.reportContent).toBe(words);
    expect(
      reportContentUrl("https://cloud.example", "https://guest.example/lunch/en", language),
    ).toBe(
      `https://cloud.example/report#menu=https%3A%2F%2Fguest.example%2Flunch%2Fen&lang=${lang}`,
    );
  },
);

it("keeps an address with its own marks whole in the report link", () => {
  const address = "https://guest.example/caf%C3%A9%20%26%20bar/en?a=1&lang=gl#x+y";
  const { hash } = new URL(reportContentUrl("https://cloud.example", address, "en"));
  expect([...new URLSearchParams(hash.slice(1))]).toEqual([
    ["menu", address],
    ["lang", "en"],
  ]);
});

it("leaves an unknown menu address out of the report link", () => {
  expect(reportContentUrl("https://cloud.example", undefined, "gl")).toBe(
    "https://cloud.example/report#lang=es",
  );
});

it.each([
  ["en", "Cancelled", "To be returned"],
  ["es", "Cancelado", "Por devolver"],
  ["ca", "Cancel·lat", "Per tornar"],
  ["gl", "Cancelado", "Por devolver"],
])("distinguishes a free cancellation from a charged one in %s", (language, cancelled, due) => {
  const { text } = guestMenuWords(language, "en");
  expect(text.cancelledFree).toBe(cancelled);
  expect(text.cancelledFree).not.toBe(text.cancelled);
  expect(text.toReturn).toBe(due);
});

it("distinguishes a Spanish request from a confirmed table", () => {
  const words = guestMenuWords("es", "en").text;
  expect(words.requestSent).toBe("Solicitud enviada");
  expect(words.tableBooked).toBe("Tu mesa está reservada");
});

it.each([
  ["es", "pago a cuenta"],
  ["ca", "pagament a compte"],
  ["gl", "pagamento a conta"],
])("names the booking advance in %s", (language, term) => {
  expect(guestMenuWords(language, "en").text.paymentWarning).toContain(term);
});
