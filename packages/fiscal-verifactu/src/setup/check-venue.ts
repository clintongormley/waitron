import { css, html } from "lit";
import type { FiscalSetupLocale } from "./strings.js";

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
    failed: "Could not complete this step.",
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
    failed: "No se pudo completar este paso.",
    chosen: "Hemos creado estas series de facturas:",
    blocked: "La hora del servidor es anterior a esta versión de Waitron.",
    rangeBlocked:
      "Waitron no puede crear series de facturas para esta fecha: está fuera del rango que cubren los códigos de serie.",
  },
} satisfies Record<"en" | "es", Record<string, string>>;

/** The rows of a `<dl class="details">` and the clock-choice buttons `ClockWait` draws. */
export const checkVenueStyles = css`
  dl.details {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    column-gap: var(--wt-space-4);
    row-gap: var(--wt-space-2);
    margin-block: var(--wt-space-3);
  }
  dl.details > div {
    display: contents;
  }
  dl.details dt {
    color: var(--wt-color-text-muted);
  }
  dl.details dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
`;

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
  failed: "No s’ha pogut completar aquest pas.",
  chosen: "Hem creat aquestes sèries de factures:",
  blocked: "L’hora del servidor és anterior a la data d’aquesta versió de Waitron.",
  rangeBlocked:
    "Waitron no pot crear sèries de factures per a aquesta data: queda fora de l’interval que cobreixen els codis de sèrie.",
};

export const checkVenueValencia = {
  checkHeading: "Comprova este local",
  detailsCorrect: "Estes dades són correctes.",
  editDetails: "Edita estes dades",
  failed: "No s’ha pogut completar este pas.",
  chosen: "Hem creat estes sèries de factures:",
  blocked: "L’hora del servidor és anterior a la data d’esta versió de Waitron.",
  rangeBlocked:
    "Waitron no pot crear sèries de factures per a esta data: queda fora de l’interval que cobrixen els codis de sèrie.",
} satisfies Partial<typeof checkVenueCa>;

/** One row of Check this venue: the label, then its value. */
export const detailRow = (label: string, value: unknown) =>
  html`<div>
    <dt>${label}</dt>
    <dd>${value}</dd>
  </div>`;

const regionNames = new Map<string, Intl.DisplayNames>();
/** A chosen backup can carry any country value, so one the browser cannot name is shown as stored. */
export function regionName(language: FiscalSetupLocale, region: string): string {
  try {
    let names = regionNames.get(language);
    if (!names) {
      names = new Intl.DisplayNames([language], { type: "region", fallback: "none" });
      regionNames.set(language, names);
    }
    return names.of(region) ?? region;
  } catch {
    return region;
  }
}

/**
 * Moves focus to a new screen's heading when focus is inside `root` or has fallen to nowhere, as
 * when the pressed button is gone; focus elsewhere on the page stays where it is.
 */
export function focusNewScreen(root: ShadowRoot, heading: HTMLElement | null): void {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (root.activeElement !== null || active === null || active === document.body) heading?.focus();
}
