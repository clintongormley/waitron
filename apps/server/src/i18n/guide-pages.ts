import type { GUIDE_PAGES } from "../guide-catalogue.js";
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
export const GUIDE_FRAME_WORDS: { en: GuideWords; es: GuideWords & { missingTwin: string } } = {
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
      backups: "Backups",
      "time-zone": TIME_ZONE_GUIDE.en.name,
      servers: "Servers",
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
      backups: "Copias de seguridad",
      "time-zone": TIME_ZONE_GUIDE.es.name,
      servers: "Servidores",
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
