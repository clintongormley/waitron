// Copied from apps/setup (certificate-export-help.ts and i18n/strings/venue.ts), which a module may
// not import; scripts/certificate-export-guides.test.ts keeps the copy equal. Each step 3 says
// "above" because the dashboard shows the guides under the file field.

import type { RegionalStaffText } from "@waitron/shared";

export const EXPORT_GUIDES = [
  {
    id: "windows",
    title: "cert_help.windows.title",
    href: "https://www.sede.fnmt.gob.es/en/preguntas-frecuentes/exp-imp-y-elim-de-certificados/-/asset_publisher/EwGOMAWPq4DV/content/1501-como-puedo-exportar-un-certificado-digital-con-google-chrome-en-windows-",
    steps: ["cert_help.windows.step1", "cert_help.windows.step2", "cert_help.windows.step3"],
  },
  {
    id: "mac",
    title: "cert_help.mac.title",
    href: "https://www.sede.fnmt.gob.es/en/preguntas-frecuentes/android-mac/-/asset_publisher/1RphW9IeUoAH/content/1379-como-puedo-exportar-mi-certificado-desde-el-llavero-de-mac-",
    steps: ["cert_help.mac.step1", "cert_help.mac.step2", "cert_help.mac.step3"],
  },
  {
    id: "firefox",
    title: "cert_help.firefox.title",
    href: "https://www.sede.fnmt.gob.es/en/preguntas-frecuentes/exp-imp-y-elim-de-certificados/-/asset_publisher/EwGOMAWPq4DV/content/1399-como-puedo-exportar-mi-certificado-con-mozilla-firefox-",
    steps: ["cert_help.firefox.step1", "cert_help.firefox.step2", "cert_help.firefox.step3"],
  },
] as const satisfies ReadonlyArray<{
  id: string;
  title: ExportGuideKey;
  href: string;
  steps: readonly ExportGuideKey[];
}>;

export const EXPORT_GUIDE_STRINGS = {
  "cert_help.aria_label": {
    "eu-ES": "Esportatu sinadura-ziurtagiria",
    "gl-ES": "Exporta o teu certificado de sinatura",
    "ca-ES": "Exporta el certificat de signatura",
    en: "Export your signing certificate",
    es: "Exporta tu certificado de firma",
  },
  "cert_help.heading": {
    "eu-ES": "Lortu ziurtagiriaren fitxategia",
    "gl-ES": "Obtén o ficheiro do teu certificado",
    "ca-ES": "Obtén el fitxer del certificat",
    "ca-ES-valencia": "Obtín el fitxer del certificat",
    en: "Get your certificate file",
    es: "Consigue el archivo de tu certificado",
  },
  "cert_help.intro": {
    "eu-ES": "Esportatu sinadura-ziurtagiria instalatuta dagoen ordenagailuan.",
    "gl-ES": "Exporta o certificado de sinatura no ordenador onde está instalado.",
    "ca-ES": "Exporta el certificat de signatura a l’ordinador on està instal·lat.",
    en: "Export the signing certificate on the computer where it is installed.",
    es: "Exporta el certificado de firma en el ordenador donde está instalado.",
  },
  "cert_help.choose": {
    "eu-ES": "Aukeratu behean ordenagailu edo nabigatzaile horri dagozkion jarraibideak.",
    "gl-ES": "Escolle abaixo as instrucións para ese ordenador ou navegador.",
    "ca-ES": "Tria les instruccions que corresponen a l’ordinador o al navegador.",
    en: "Choose the instructions for that computer or browser below.",
    es: "Elige abajo las instrucciones para ese ordenador o navegador.",
  },
  "cert_help.transfer": {
    "eu-ES":
      "Ziurtagiria beste ordenagailu batean badago, esportatu han eta ekarri fitxategia gailu honetara.",
    "gl-ES":
      "Se o teu certificado está noutro ordenador, expórtao alí e pasa o ficheiro a este dispositivo.",
    "ca-ES":
      "Si tens el certificat en un altre ordinador, exporta’l allà i passa el fitxer al dispositiu que fas servir ara.",
    "ca-ES-valencia":
      "Si tens el certificat en un altre ordinador, exporta’l allí i passa el fitxer al dispositiu que fas servir ara.",
    en: "If your certificate is on another computer, export it there and transfer the file to this device.",
    es: "Si tu certificado está en otro ordenador, expórtalo allí y pasa el archivo a este dispositivo.",
  },
  "cert_help.other_guides": {
    "eu-ES": "Beste ordenagailu edo nabigatzaile batetik esportatu nahi duzu?",
    "gl-ES": "Exportas desde outro ordenador ou navegador?",
    "ca-ES": "L’exportes des d’un altre ordinador o navegador?",
    en: "Exporting from a different computer or browser?",
    es: "¿Lo exportas desde otro ordenador o navegador?",
  },
  "cert_help.fnmt_link": {
    "eu-ES": "FNMTren jarraibideak ziurtagiria esportatzeko",
    "gl-ES": "Instrucións de exportación da FNMT",
    "ca-ES": "Instruccions d’exportació de la FNMT",
    en: "FNMT export instructions",
    es: "Instrucciones de exportación de la FNMT",
  },
  "cert_help.windows.title": {
    "eu-ES": "Windows (Chrome)",
    "gl-ES": "Windows (Chrome)",
    "ca-ES": "Windows (Chrome)",
    en: "Windows (Chrome)",
    es: "Windows (Chrome)",
  },
  "cert_help.windows.step1": {
    "eu-ES":
      "Chromeren ezarpenetan, ireki Pribatutasuna eta segurtasuna. Ondoren, aukeratu Segurtasuna, Kudeatu ziurtagiriak eta Kudeatu Windowsetik inportatutako ziurtagiriak.",
    "gl-ES":
      "Na configuración de Chrome, abre Privacidade e seguridade, despois Seguridade, Xestionar certificados e Xestionar certificados importados de Windows.",
    "ca-ES":
      "A la configuració de Chrome, ves a «Privadesa i seguretat», «Seguretat» i «Gestiona els certificats». Obre «Gestiona els certificats importats de Windows».",
    "ca-ES-valencia":
      "A la configuració de Chrome, ves a «Privadesa i seguretat», «Seguretat» i «Gestiona els certificats». Obri «Gestiona els certificats importats de Windows».",
    en: "In Chrome Settings, open Privacy and security, then Security, Manage certificates and Manage imported certificates from Windows.",
    es: "En la configuración de Chrome, abre Privacidad y seguridad, después Seguridad, Gestionar certificados y Gestionar certificados importados de Windows.",
  },
  "cert_help.windows.step2": {
    "eu-ES":
      "Hautatu sinadura-ziurtagiria eta aukeratu Esportatu. Windowsen morroian, aukeratu gako pribatua esportatzea eta utzi esportazio-formatu lehenetsia.",
    "gl-ES":
      "Selecciona o teu certificado de sinatura e escolle Exportar. No asistente de Windows, escolle exportar a chave privada e deixa o formato de exportación predeterminado.",
    "ca-ES":
      "Selecciona el certificat de signatura i tria l’opció d’exportació. A l’assistent de Windows, tria exportar la clau privada i deixa el format d’exportació predeterminat.",
    en: "Select your signing certificate and choose Export. In the Windows wizard, choose to export the private key and keep the default export format.",
    es: "Selecciona tu certificado de firma y elige Exportar. En el asistente de Windows, elige exportar la clave privada y deja el formato de exportación predeterminado.",
  },
  "cert_help.windows.step3": {
    "eu-ES":
      "Ezarri eta berretsi esportatzeko pasahitza, aukeratu non gorde fitxategia eta amaitu morroia. Hautatu goian sortu berri duzun .pfx edo .p12 fitxategia eta idatzi esportatzeko pasahitza.",
    "gl-ES":
      "Escribe e confirma un contrasinal de exportación, escolle onde gardar o ficheiro e remata o asistente. Escolle arriba o ficheiro .pfx ou .p12 resultante e introduce ese contrasinal de exportación.",
    "ca-ES":
      "Escriu i confirma una contrasenya d’exportació, tria on desar el fitxer i acaba l’assistent. Tria més amunt el fitxer .pfx o .p12 que has desat i escriu la contrasenya d’exportació.",
    "ca-ES-valencia":
      "Escriu i confirma una contrasenya d’exportació, tria on guardar el fitxer i acaba l’assistent. Tria més amunt el fitxer .pfx o .p12 que has guardat i escriu la contrasenya d’exportació.",
    en: "Set and confirm an export password, choose where to save the file, then finish the wizard. Choose the resulting .pfx or .p12 file above and enter that export password.",
    es: "Escribe y confirma una contraseña de exportación, elige dónde guardar el archivo y termina el asistente. Elige arriba el archivo .pfx o .p12 resultante e introduce esa contraseña de exportación.",
  },
  "cert_help.mac.title": {
    "eu-ES": "macOS (Keychain Access)",
    "gl-ES": "macOS (Keychain Access)",
    "ca-ES": "macOS (Accés a Clauers)",
    en: "macOS (Keychain Access)",
    es: "macOS (Acceso a Llaveros)",
  },
  "cert_help.mac.step1": {
    "eu-ES":
      "Aplikazioak atalean, ireki Utilitateak eta gero Keychain Access. Nire ziurtagiriak atalean, hautatu sinadura-ziurtagiria.",
    "gl-ES":
      "Abre Keychain Access en Applications → Utilities. En «My Certificates», selecciona o certificado de sinatura.",
    "ca-ES":
      "Obre l’app Accés a Clauers des d’Aplicacions, a Utilitats. Selecciona el certificat de signatura a l’apartat «Els meus certificats».",
    "ca-ES-valencia":
      "Obri l’app Accés a Clauers des d’Aplicacions, a Utilitats. Selecciona el certificat de signatura a l’apartat «Els meus certificats».",
    en: "Open Keychain Access from Applications, Utilities. Under My Certificates, select your signing certificate.",
    es: "Abre Acceso a Llaveros desde Aplicaciones, Utilidades. En Mis certificados, selecciona tu certificado de firma.",
  },
  "cert_help.mac.step2": {
    "eu-ES":
      "Aukeratu Fitxategia eta gero Esportatu elementuak. Aukeratu .p12 fitxategiaren izena eta karpeta.",
    "gl-ES": "Escolle File → Export Items. Escolle un nome e un cartafol para o ficheiro .p12.",
    "ca-ES":
      "Al menú Arxiu, tria l’opció d’exportació. Tria un nom i una carpeta per al fitxer .p12.",
    en: "Choose File, Export Items. Choose a name and folder for the .p12 file.",
    es: "Elige Archivo, Exportar ítems. Elige un nombre y una carpeta para el archivo .p12.",
  },
  "cert_help.mac.step3": {
    "eu-ES":
      "Ezarri eta berretsi esportatzeko pasahitza. Hautatu goian gordetako .p12 fitxategia eta idatzi pasahitz hori.",
    "gl-ES":
      "Escribe e confirma un contrasinal de exportación. Escolle arriba o ficheiro .p12 gardado e introduce ese contrasinal.",
    "ca-ES":
      "Escriu i confirma una contrasenya d’exportació. Tria més amunt el fitxer .p12 que has desat i escriu la contrasenya.",
    "ca-ES-valencia":
      "Escriu i confirma una contrasenya d’exportació. Tria més amunt el fitxer .p12 que has guardat i escriu la contrasenya.",
    en: "Set and confirm an export password. Choose the saved .p12 file above and enter that password.",
    es: "Escribe y confirma una contraseña de exportación. Elige arriba el archivo .p12 guardado e introduce esa contraseña.",
  },
  "cert_help.firefox.title": {
    "eu-ES": "Firefox",
    "gl-ES": "Firefox",
    "ca-ES": "Firefox",
    en: "Firefox",
    es: "Firefox",
  },
  "cert_help.firefox.step1": {
    "eu-ES":
      "Firefoxen ezarpenetan, bilatu Ziurtagiriak. Ireki ziurtagirien kudeatzailea eta gero Zure ziurtagiriak fitxa.",
    "gl-ES":
      "Abre os Axustes de Firefox e busca Certificados. Abre o administrador de certificados e a súa pestana Os seus certificados.",
    "ca-ES":
      "Obre els «Paràmetres» de Firefox i cerca «Certificats». Al gestor de certificats, obre la pestanya «Els vostres certificats».",
    "ca-ES-valencia":
      "Obri els «Paràmetres» de Firefox i busca «Certificats». Al gestor de certificats, obri la pestanya «Els vostres certificats».",
    en: "Open Firefox Settings and find Certificates. Open the certificate manager and its Your Certificates tab.",
    es: "Abre los Ajustes de Firefox y busca Certificados. Abre el administrador de certificados y su pestaña Sus certificados.",
  },
  "cert_help.firefox.step2": {
    "eu-ES":
      "Hautatu sinadura-ziurtagiria eta aukeratu Egin babeskopia. Aukeratu karpeta eta .p12 amaiera duen fitxategi-izena.",
    "gl-ES":
      "Selecciona o teu certificado de sinatura e escolle Facer copia de seguridade. Escolle un cartafol e un nome de ficheiro que remate en .p12.",
    "ca-ES":
      "Selecciona el certificat de signatura i tria «Fes-ne còpia de seguretat…». Tria una carpeta i un nom de fitxer que acabi en .p12.",
    "ca-ES-valencia":
      "Selecciona el certificat de signatura i tria «Fes-ne còpia de seguretat…». Tria una carpeta i un nom de fitxer que acabe en .p12.",
    en: "Select your signing certificate and choose Backup. Choose a folder and a filename ending in .p12.",
    es: "Selecciona tu certificado de firma y elige Hacer copia. Elige una carpeta y un nombre de archivo que termine en .p12.",
  },
  "cert_help.firefox.step3": {
    "eu-ES":
      "Eskatuz gero, idatzi Firefoxen pasahitz nagusia. Gero, ezarri eta berretsi esportatutako kopiaren pasahitza. Hautatu goian .p12 fitxategi hori eta idatzi esportatzeko pasahitza.",
    "gl-ES":
      "Introduce o contrasinal principal de Firefox se cho pide e, despois, escribe e confirma un contrasinal para a copia de seguridade exportada. Escolle arriba ese ficheiro .p12 e introduce o contrasinal de exportación.",
    "ca-ES":
      "Si Firefox et demana la contrasenya principal, escriu-la. Després, escriu i confirma una contrasenya per a la còpia exportada. Tria més amunt el fitxer .p12 i escriu la contrasenya d’exportació.",
    en: "Enter Firefox's primary password if requested, then set and confirm a password for the exported copy. Choose that .p12 file above and enter the export password.",
    es: "Introduce la contraseña principal de Firefox si te la pide y, después, escribe y confirma una contraseña para la copia exportada. Elige arriba ese archivo .p12 e introduce la contraseña de exportación.",
  },
} as const satisfies Record<string, { en: string; es: string } & RegionalStaffText>;

export type ExportGuideKey = keyof typeof EXPORT_GUIDE_STRINGS;
