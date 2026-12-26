import { detailListStyles } from "@waitron/ui";
import { css } from "lit";
import { fiscalSetupStrings } from "./strings.js";

/** The Check this venue words the setup, restore and handover pages share. */
export const checkVenueStrings = {
  en: {
    checkHeading: "Check this venue",
    environment: "Environment",
    production: "Production",
    preproduction: "Preproduction",
    country: "Country",
    taxId: "Taxpayer NIF",
    zone: "Time zone",
    detailsCorrect: "These details are correct.",
    proceed: "Proceed",
    editDetails: "Edit these details",
    compareAgain: "Compare the clocks again",
    tryAgain: "Try again",
    failed: fiscalSetupStrings.en.refusal,
    chosen: "We've created these invoice series:",
    blocked: "The box's time is earlier than this Waitron release.",
    rangeBlocked:
      "Waitron cannot create invoice series for this date: it is outside the range the series codes cover.",
  },
  es: {
    checkHeading: "Comprueba este local",
    environment: "Entorno",
    production: "Producción",
    preproduction: "Preproducción",
    country: "País",
    taxId: "NIF del contribuyente",
    zone: "Zona horaria",
    detailsCorrect: "Estos datos son correctos.",
    proceed: "Continuar",
    editDetails: "Editar estos datos",
    compareAgain: "Volver a comparar los relojes",
    tryAgain: "Volver a intentarlo",
    failed: fiscalSetupStrings.es.refusal,
    chosen: "Hemos creado estas series de facturas:",
    blocked: "La hora del servidor es anterior a esta versión de Waitron.",
    rangeBlocked:
      "Waitron no puede crear series de facturas para esta fecha: está fuera del rango que cubren los códigos de serie.",
  },
} satisfies Record<"en" | "es", Record<string, string>>;

/** The detail list's rows and the clock-choice buttons `ClockWait` draws. */
export const checkVenueStyles = [
  detailListStyles,
  css`
    .choices {
      display: flex;
      flex-wrap: wrap;
      gap: var(--wt-space-2);
    }
  `,
];

export const checkVenueCa: Record<keyof typeof checkVenueStrings.en, string> = {
  checkHeading: "Comprova aquest local",
  environment: "Entorn",
  production: "Producció",
  preproduction: "Preproducció",
  country: "País",
  taxId: "NIF del contribuent",
  zone: "Zona horària",
  detailsCorrect: "Aquestes dades són correctes.",
  proceed: "Continua",
  editDetails: "Edita aquestes dades",
  compareAgain: "Torna a comparar els rellotges",
  tryAgain: "Torna-ho a provar",
  failed: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  chosen: "Hem creat aquestes sèries de factures:",
  blocked: "L’hora del servidor és anterior a la data d’aquesta versió de Waitron.",
  rangeBlocked:
    "Waitron no pot crear sèries de factures per a aquesta data: queda fora de l’interval que cobreixen els codis de sèrie.",
};

export const checkVenueEu: typeof checkVenueCa = {
  checkHeading: "Egiaztatu lokal hau",
  environment: "Ingurunea",
  production: "Produkzioa",
  preproduction: "Aurreprodukzioa",
  country: "Herrialdea",
  taxId: "Zergadunaren IFZ",
  zone: "Ordu-eremua",
  detailsCorrect: "Datu hauek zuzenak dira.",
  proceed: "Jarraitu",
  editDetails: "Editatu datu hauek",
  compareAgain: "Konparatu berriro erlojuak",
  tryAgain: "Saiatu berriro",
  failed: "Eragiketak huts egin du, saiatu berriro.",
  chosen: "Faktura-serie hauek sortu ditugu:",
  blocked: "Waitron zerbitzariaren ordua Waitronen bertsio honen data baino lehenagokoa da.",
  rangeBlocked:
    "Waitronek ezin du data honetarako faktura-serierik sortu, serie-kodeek hartzen duten tartetik kanpo dagoelako.",
};

export const checkVenueGl: typeof checkVenueCa = {
  checkHeading: "Comproba este local",
  environment: "Contorno",
  production: "Produción",
  preproduction: "Preprodución",
  country: "País",
  taxId: "NIF do contribuínte",
  zone: "Fuso horario",
  detailsCorrect: "Estes datos son correctos.",
  proceed: "Continúa",
  editDetails: "Edita estes datos",
  compareAgain: "Volve comparar os reloxos",
  tryAgain: "Téntao de novo",
  failed: "Non se puido completar a solicitude. Téntao de novo.",
  chosen: "Creamos estas series de facturas:",
  blocked: "A hora do servidor é anterior á data desta versión de Waitron.",
  rangeBlocked:
    "Waitron non pode crear series de facturas para esta data porque queda fóra do intervalo que cobren os códigos de serie.",
};

export const checkVenueValencia = {
  checkHeading: "Comprova este local",
  detailsCorrect: "Estes dades són correctes.",
  editDetails: "Edita estes dades",
  chosen: "Hem creat estes sèries de factures:",
  blocked: "L’hora del servidor és anterior a la data d’esta versió de Waitron.",
  rangeBlocked:
    "Waitron no pot crear sèries de factures per a esta data: queda fora de l’interval que cobrixen els codis de sèrie.",
} satisfies Partial<typeof checkVenueCa>;

export { detailRow } from "@waitron/ui";

/**
 * Moves focus to a new screen's heading when focus is inside `root` or has fallen to nowhere, as
 * when the pressed button is gone; focus elsewhere on the page stays where it is.
 */
export function focusNewScreen(root: ShadowRoot, heading: HTMLElement | null): void {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (root.activeElement !== null || active === null || active === document.body) heading?.focus();
}
