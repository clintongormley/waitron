import type { GUIDE_LANGUAGES, GUIDE_PAGES } from "../guide-catalogue.js";
import { BACKUP_RECOVERY_GUIDE_TITLE } from "./backup-recovery-guide.js";
import { BOX_STATUS_GUIDE_TITLE } from "./box-status-guide.js";
import { DATA_PROTECTION_GUIDE_TITLE } from "./data-protection-guide.js";
import { GUIDE_CERTIFICATE_TITLE } from "./guide-certificate.js";
import { PURCHASES_GUIDE_TITLE } from "./guide-purchases.js";
import { STAFF_GUIDE_TITLE } from "./staff.js";
import { TABLE_SERVICE_GUIDE_TITLE } from "./table-service-guide.js";
import { TILL_NOTICES_GUIDE_TITLE } from "./till-notices-guide.js";
import { TIME_ZONE_GUIDE } from "./time-zone-guide.js";

type GuidePage = (typeof GUIDE_PAGES)[number];

interface GuideWords {
  trail: string;
  names: Record<GuidePage, string>;
  notFoundTitle: string;
  notFound: string;
  brokenTitle: string;
  broken: string;
}

/** English is required, so only a translation carries the line saying its page fell back to English. */
type Translation = GuideWords & { missingTwin: string };
const ca: Translation = {
  trail: "Guia de Waitron",
  names: {
    products: "Productes",
    modules: "Mòduls",
    modifiers: "Extres i opcions",
    "content-and-images": "Idiomes i fotos",
    "kitchen-service": "Servei a les estacions",
    appearance: "Aspecte",
    "aeat-certificate": GUIDE_CERTIFICATE_TITLE.ca,
    "table-service": TABLE_SERVICE_GUIDE_TITLE.ca,
    staff: STAFF_GUIDE_TITLE.ca,
    "data-protection": DATA_PROTECTION_GUIDE_TITLE.ca,
    purchases: PURCHASES_GUIDE_TITLE.ca,
    invoices: "Factures",
    sales: "Vendes",
    "till-notices": TILL_NOTICES_GUIDE_TITLE.ca,
    "box-status": BOX_STATUS_GUIDE_TITLE.ca,
    "fiscal-filing": "Enviament fiscal",
    "backup-recovery": BACKUP_RECOVERY_GUIDE_TITLE.ca,
    "another-box": "Instal·la Waitron en un altre servidor",
    backups: "Còpies de seguretat",
    "time-zone": TIME_ZONE_GUIDE.ca.name,
    servers: "Servidors",
    "going-live": "Passa a vendes reals",
    printers: "Impressores",
    devices: "Dispositius",
    "card-readers": "Lectors de targetes",
    email: "Correu electrònic",
    "opening-hours": "Festius a Horari d’obertura",
    about: "Quant a Waitron",
  },
  missingTwin: "Aquesta pàgina encara no està disponible en català. Es mostra en anglès.",
  notFoundTitle: "No s’ha trobat la pàgina",
  notFound: "No hi ha cap pàgina de la guia en aquesta adreça.",
  brokenTitle: "Pàgina no disponible",
  broken: "No s’ha pogut mostrar aquesta pàgina de la guia.",
};

export const GUIDE_FRAME_WORDS: { en: GuideWords } & Record<
  Exclude<(typeof GUIDE_LANGUAGES)[number], "en">,
  Translation
> = {
  ca,
  "ca-ES-valencia": {
    ...ca,
    names: { ...ca.names, "kitchen-service": "Servici a les estacions" },
    missingTwin: "Esta pàgina encara no està disponible en valencià. Es mostra en anglés.",
    notFound: "No hi ha cap pàgina de la guia en esta adreça.",
    broken: "No s’ha pogut mostrar esta pàgina de la guia.",
  },
  gl: {
    trail: "Guía de Waitron",
    names: {
      products: "Produtos",
      modules: "Módulos",
      modifiers: "Extras e opcións",
      "content-and-images": "Idiomas e fotos",
      "kitchen-service": "Servizo nas estacións",
      appearance: "Aspecto",
      "aeat-certificate": GUIDE_CERTIFICATE_TITLE.gl,
      "table-service": TABLE_SERVICE_GUIDE_TITLE.gl,
      staff: STAFF_GUIDE_TITLE.gl,
      "data-protection": DATA_PROTECTION_GUIDE_TITLE.gl,
      purchases: PURCHASES_GUIDE_TITLE.gl,
      invoices: "Facturas",
      sales: "Vendas",
      "till-notices": TILL_NOTICES_GUIDE_TITLE.gl,
      "box-status": BOX_STATUS_GUIDE_TITLE.gl,
      "fiscal-filing": "Envío á AEAT",
      "backup-recovery": BACKUP_RECOVERY_GUIDE_TITLE.gl,
      "another-box": "Instala Waitron noutro servidor",
      backups: "Copias de seguridade",
      "time-zone": TIME_ZONE_GUIDE.gl.name,
      servers: "Servidores",
      "going-live": "Pasa a vendas reais",
      printers: "Impresoras",
      devices: "Dispositivos",
      "card-readers": "Lectores de tarxetas",
      email: "Correo electrónico",
      "opening-hours": "Festivos en Horario de apertura",
      about: "Sobre Waitron",
    },
    missingTwin: "Esta páxina aínda non está dispoñible en galego. Amósase en inglés.",
    notFoundTitle: "Non se atopou a páxina",
    notFound: "Non hai ningunha páxina da guía neste enderezo.",
    brokenTitle: "Páxina non dispoñible",
    broken: "Non se puido amosar esta páxina da guía.",
  },
  en: {
    trail: "Waitron guide",
    names: {
      products: "Products",
      modules: "Modules",
      modifiers: "Extras and options",
      "content-and-images": "Languages and photos",
      "kitchen-service": "Station service",
      appearance: "Appearance",
      "aeat-certificate": GUIDE_CERTIFICATE_TITLE.en,
      "table-service": TABLE_SERVICE_GUIDE_TITLE.en,
      staff: STAFF_GUIDE_TITLE.en,
      "data-protection": DATA_PROTECTION_GUIDE_TITLE.en,
      purchases: PURCHASES_GUIDE_TITLE.en,
      invoices: "Invoices",
      sales: "Sales",
      "till-notices": TILL_NOTICES_GUIDE_TITLE.en,
      "box-status": BOX_STATUS_GUIDE_TITLE.en,
      "fiscal-filing": "Fiscal filing",
      "backup-recovery": BACKUP_RECOVERY_GUIDE_TITLE.en,
      "another-box": "Set up Waitron on another box",
      backups: "Backups",
      "time-zone": TIME_ZONE_GUIDE.en.name,
      servers: "Servers",
      "going-live": "Going live",
      printers: "Printers",
      devices: "Devices",
      "card-readers": "Card readers",
      email: "Email",
      "opening-hours": "Public holidays in Opening hours",
      about: "About Waitron",
    },
    notFoundTitle: "Page not found",
    notFound: "There is no guide page at this address.",
    brokenTitle: "Page unavailable",
    broken: "This guide page could not be shown.",
  },
  es: {
    trail: "Guía de Waitron",
    names: {
      products: "Productos",
      modules: "Módulos",
      modifiers: "Extras y opciones",
      "content-and-images": "Idiomas y fotos",
      "kitchen-service": "Servicio de estaciones",
      appearance: "Apariencia",
      "aeat-certificate": GUIDE_CERTIFICATE_TITLE.es,
      "table-service": TABLE_SERVICE_GUIDE_TITLE.es,
      staff: STAFF_GUIDE_TITLE.es,
      "data-protection": DATA_PROTECTION_GUIDE_TITLE.es,
      purchases: PURCHASES_GUIDE_TITLE.es,
      invoices: "Facturas",
      sales: "Ventas",
      "till-notices": TILL_NOTICES_GUIDE_TITLE.es,
      "box-status": BOX_STATUS_GUIDE_TITLE.es,
      "fiscal-filing": "Remisión a la AEAT",
      "backup-recovery": BACKUP_RECOVERY_GUIDE_TITLE.es,
      "another-box": "Instala Waitron en otro servidor",
      backups: "Copias de seguridad",
      "time-zone": TIME_ZONE_GUIDE.es.name,
      servers: "Servidores",
      "going-live": "Pasar a ventas reales",
      printers: "Impresoras",
      devices: "Dispositivos",
      "card-readers": "Lectores de tarjetas",
      email: "Correo electrónico",
      "opening-hours": "Festivos en Horario de apertura",
      about: "Acerca de Waitron",
    },
    missingTwin: "Esta página aún no está en español. Se muestra en inglés.",
    notFoundTitle: "Página no encontrada",
    notFound: "No hay ninguna página de la guía en esta dirección.",
    brokenTitle: "Página no disponible",
    broken: "No se ha podido mostrar esta página de la guía.",
  },
};
