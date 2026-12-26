const certificateCa = {
  current: "Certificat actual (empremta SHA-256)",
  previous: "Certificat anterior (empremta SHA-256)",
  match: "Elimina el certificat anterior només si coincideixen tant el nom com l’empremta.",
  shared:
    "Si un servidor de reserva o un altre servidor encara utilitza el certificat anterior, conserva’l fins que tingui el nou. Si és el de reserva, espera que es restableixi i es torni a unir al local. Després, elimina el certificat anterior.",
  unavailable:
    "Deixa els certificats instal·lats com estan. Baixa i instal·la el certificat que es mostra aquí.",
  thumbprint: "Al Windows, obre Detalls i compara l’empremta digital (SHA-1).",
};
const trustCa = {
  title: "Waitron — connecta’t a aquest servidor",
  heading: "Connecta’t de manera segura a aquest servidor Waitron",
  spareLead: (link: string) =>
    `Vols afegir un servidor de reserva? No et cal el certificat d’aquest servidor. Obre aquesta adreça (${link}) i accepta l’avís del navegador.`,
  intro: (spare: boolean) =>
    `${spare ? "En els altres casos, instal·la" : "Instal·la"} el certificat de Waitron abans d’introduir contrasenyes o dades sensibles en aquest lloc web.`,
  remove: "Elimina el certificat anterior d’aquest servidor",
  removeIntro:
    "Si ja has instal·lat un certificat de Waitron en aquest dispositiu, compara’l amb l’anterior que veus a sota. Si el nom o l’empremta no coincideixen, deixa’l com està.",
  findDevice:
    "Busca el dispositiu al pas 3. Les instruccions comencen per com eliminar el certificat anterior.",
  reopen: "Després, tanca del tot el navegador i torna a obrir aquesta pàgina.",
  removeFirst: "Segueix les instruccions del pas 1 per eliminar el certificat.",
  managed:
    "Fes aquests passos als ajustos del dispositiu. Els noms dels menús varien segons la versió. Si el dispositiu bloqueja la instal·lació, utilitza’n un del local que la permeti.",
  install: "Instal·la el certificat al dispositiu",
  otherDevices: "Utilitzes un altre dispositiu?",
  get: "Obtén el certificat",
  download: "Baixa el certificat",
  downloadHelp: (filename: string) =>
    `Si el navegador et demana que confirmis la baixada, tria <strong>Conserva</strong> o <strong>Baixa</strong> per desar el fitxer. Si la baixada no comença, elimina el fitxer <code>${filename}</code> anterior de les baixades i torna-ho a provar.`,
  unavailable:
    "Aquest servidor no té cap certificat per baixar. Un avís de certificat indica que no s’ha pogut verificar la connexió. Aquesta pàgina no pot substituir un certificat instal·lat per separat. Si vas baixar el certificat abans de reinstal·lar el servidor, pot ser que ja no sigui vàlid.",
  open: "Obre Waitron",
  openHelp:
    'Obre Waitron amb l’enllaç de sota i comprova la barra d’adreces. Si encara hi diu <span class="warning-words">No és segur</span>, torna aquí i comença de nou pel pas 1.',
  qr: "Obre aquesta pàgina en un altre dispositiu",
};
export const NOT_SET_UP_WORDS = {
  "eu-ES":
    "Waitron zerbitzari hau ez dago oraindik konfiguratuta. Lokalean dagoeneko Waitron erabiltzen baduzue benetako salmentak egiteko, ez instalatu ziurtagiri hau.",
  "gl-ES":
    "Este servidor aínda non está configurado. Se o local xa usa Waitron para vendas reais, non instales este certificado.",
  "ca-ES":
    "Aquest servidor encara no està configurat. Si el local ja fa servir Waitron per a vendes reals, no instal·lis aquest certificat.",
  "ca-ES-valencia":
    "Este servidor encara no està configurat. Si el local ja usa Waitron per a vendes reals, no instal·les este certificat.",
  en: "This box is not set up yet. If this venue already uses Waitron for real sales, do not install this certificate.",
  es: "Este servidor aún no está configurado. Si el local ya usa Waitron para ventas reales, no instales este certificado.",
} as const;

export const CERTIFICATE_WORDS = {
  "eu-ES": {
    current: "Uneko ziurtagiria (SHA-256 hatz-marka)",
    previous: "Aurreko ziurtagiria (SHA-256 hatz-marka)",
    match: "Ezabatu aurreko ziurtagiria izena eta hatz-marka biak bat badatoz soilik.",
    shared:
      "Ordezko Waitron zerbitzariak edo beste zerbitzariren batek aurreko ziurtagiria erabiltzen badu oraindik, gorde ezazu zerbitzari horrek berria izan arte. Ordezkoa bada, itxaron berrezarri eta berriro lokalarekin bat egin arte. Ondoren, ezabatu aurreko ziurtagiria.",
    unavailable:
      "Utzi instalatutako ziurtagiriak dauden bezala. Deskargatu eta instalatu hemen ageri den ziurtagiria.",
    thumbprint: "Windowsen, ireki «Detalles» eta alderatu hatz-marka, «Huella digital» (SHA-1).",
  },
  "gl-ES": {
    current: "Certificado actual (pegada dixital SHA-256)",
    previous: "Certificado anterior (pegada dixital SHA-256)",
    match: "Elimina o certificado anterior só se coinciden tanto o nome como a pegada dixital.",
    shared:
      "Se o servidor de reserva ou outro servidor aínda usa o certificado anterior, consérvao ata que ese servidor teña o novo. Se é o de reserva, agarda a que se restableza e se volva unir ao local. Despois, elimina o certificado anterior.",
    unavailable:
      "Deixa os certificados instalados como están. Descarga e instala o certificado que se mostra aquí.",
    thumbprint: "En Windows, abre «Detalles» e compara a pegada dixital, «Huella digital» (SHA-1).",
  },
  "ca-ES": certificateCa,
  "ca-ES-valencia": {
    ...certificateCa,
    thumbprint: "Al Windows, obri Detalls i compara l’empremta digital (SHA-1).",
    match: "Elimina el certificat anterior només si coincidixen tant el nom com l’empremta.",
    shared:
      "Si un servidor de reserva o un altre servidor encara utilitza el certificat anterior, conserva’l fins que tinga el nou. Si és el de reserva, espera que es restablisca i es torne a unir al local. Després, elimina el certificat anterior.",
    unavailable:
      "Deixa els certificats instal·lats com estan. Baixa i instal·la el certificat que es mostra ací.",
  },
  en: {
    current: "Current certificate (SHA-256 fingerprint)",
    previous: "Previous certificate (SHA-256 fingerprint)",
    match: "Remove the previous certificate only if both its name and fingerprint match.",
    shared:
      "If a spare or another box still uses the previous certificate, keep it installed until that box has its new certificate. For a spare, wait until it has been reset and rejoined. Then remove the old certificate.",
    unavailable:
      "Leave installed certificates alone. Download and install the certificate shown here.",
    thumbprint: "Windows: open Details and compare Thumbprint (SHA-1).",
  },
  es: {
    current: "Certificado actual (huella SHA-256)",
    previous: "Certificado anterior (huella SHA-256)",
    match: "Elimina el certificado anterior solo si coinciden el nombre y la huella.",
    shared:
      "Si un servidor de reserva u otro servidor aún usa el certificado anterior, consérvalo hasta que ese servidor tenga el nuevo. Si es el de reserva, espera a que se restablezca y se vuelva a unir al local. Después, elimina el certificado anterior.",
    unavailable:
      "Deja los certificados instalados como están. Descarga e instala el certificado que se muestra aquí.",
    thumbprint: "En Windows, abre Detalles y compara la Huella digital (SHA-1).",
  },
} as const;

export const TRUST_PAGE_WORDS = {
  "eu-ES": {
    title: "Waitron. Konektatu Waitron zerbitzari honetara",
    heading: 'Konektatu <span class="accent">modu seguruan</span> Waitron zerbitzari honetara',
    spareLead: (link: string) =>
      `Ordezko Waitron zerbitzari bat gehitu nahi duzu? Ez duzu zerbitzari honen ziurtagiririk behar. Ireki helbide hau (${link}) eta onartu nabigatzailearen abisua.`,
    intro: (spare: boolean) =>
      `${spare ? "Bestela, instalatu" : "Instalatu"} Waitronen ziurtagiria webgune honetan pasahitzak edo isilpeko datuak sartu aurretik.`,
    remove: "Ezabatu Waitron zerbitzari honen aurreko ziurtagiria",
    removeIntro:
      "Gailu honetan Waitronen ziurtagiri bat instalatu baduzu, alderatu behean ageri den aurreko ziurtagiriarekin. Izena edo hatz-marka bat ez badator, ez ezabatu.",
    findDevice:
      "Bilatu zure gailua 3. urratsean. Argibideek aurreko ziurtagiria nola ezabatu azaltzen dute lehenik.",
    reopen: "Ondoren, itxi nabigatzailea erabat eta ireki berriro orri hau.",
    removeFirst: "Jarraitu 1. urratseko argibideei aurreko ziurtagiria ezabatzeko.",
    managed:
      "Urrats hauetan gailuaren ezarpenak erabiltzen dira, terminalik gabe. Menuen izenak bertsioaren arabera aldatzen dira. Gailuak instalazioa eragozten badu, erabili instalatzen uzten duen lokaleko gailu bat.",
    install: "Instalatu zure gailuan",
    otherDevices: "Beste gailu bat erabiltzen duzu?",
    get: "Eskuratu ziurtagiria",
    download: "Deskargatu ziurtagiria",
    downloadHelp: (filename: string) =>
      `Nabigatzaileak deskarga berresteko eskatzen badizu, aukeratu <strong>Gorde</strong> edo <strong>Deskargatu</strong> fitxategia gordetzeko. Deskarga hasten ez bada, ezabatu aurreko <code>${filename}</code> fitxategia deskargetatik eta saiatu berriro.`,
    unavailable:
      "Waitron zerbitzari honetan ez dago deskargatzeko ziurtagiririk. Ziurtagiriaren abisuak esan nahi du ezin izan dela konexioa egiaztatu. Orri honek ezin du aparte instalatutako ziurtagiri bat ordeztu. Zerbitzaria berriro instalatu aurretik deskargatu bazenuen ziurtagiria, baliteke jada baliozkoa ez izatea.",
    open: "Ireki Waitron",
    openHelp:
      'Ireki Waitron beheko estekaren bidez eta begiratu helbide-barrari. Oraindik <span class="warning-words">Ez da segurua</span> ageri bada, itzuli hona eta hasi berriro 1. urratsetik.',
    qr: "Ireki orri hau beste gailu batean",
  },
  "gl-ES": {
    title: "Waitron. Conéctate a este servidor",
    heading: "Conéctate de forma segura a este servidor Waitron",
    spareLead: (link: string) =>
      `Queres engadir un servidor de reserva? Non precisas o certificado deste servidor. Abre este enderezo (${link}) e acepta o aviso do navegador.`,
    intro: (spare: boolean) =>
      `${spare ? "Nos demais casos, instala" : "Instala"} o certificado de Waitron antes de introducir contrasinais ou datos confidenciais neste sitio web.`,
    remove: "Elimina o certificado anterior deste servidor",
    removeIntro:
      "Se xa instalaches un certificado de Waitron neste dispositivo, compárao co certificado anterior que aparece abaixo. Se o nome ou a pegada dixital non coinciden, non o elimines.",
    findDevice:
      "Busca o teu dispositivo no paso 3. As instrucións comezan por explicar como eliminar o certificado anterior.",
    reopen: "Despois, pecha o navegador por completo e volve abrir esta páxina.",
    removeFirst: "Segue as instrucións do paso 1 para eliminar o certificado anterior.",
    managed:
      "Estes pasos usan os axustes do dispositivo, sen recorrer ao terminal. Os nomes dos menús varían segundo a versión. Se o dispositivo bloquea a instalación, usa un do local que a permita.",
    install: "Instálao no teu dispositivo",
    otherDevices: "Usas outro dispositivo?",
    get: "Obtén o certificado",
    download: "Descarga o certificado",
    downloadHelp: (filename: string) =>
      `Se o navegador che pide que confirmes a descarga, escolle <strong>Conservar</strong> ou <strong>Descargar</strong> para gardar o ficheiro. Se a descarga non comeza, elimina o ficheiro <code>${filename}</code> anterior das descargas e téntao de novo.`,
    unavailable:
      "Este servidor non ten ningún certificado para descargar. Un aviso de certificado indica que non se puido verificar a conexión. Esta páxina non pode substituír un certificado instalado por separado. Se descargaches o certificado antes de reinstalar o servidor, pode que xa non sexa válido.",
    open: "Abre Waitron",
    openHelp:
      'Abre Waitron coa ligazón de abaixo e comproba a barra de enderezos. Se aínda aparece <span class="warning-words">Non seguro</span>, volve aquí e comeza de novo polo paso 1.',
    qr: "Abre esta páxina noutro dispositivo",
  },
  "ca-ES": trustCa,
  "ca-ES-valencia": {
    ...trustCa,
    get: "Obtín el certificat",
    title: "Waitron — connecta’t a este servidor",
    heading: "Connecta’t de manera segura a este servidor Waitron",
    spareLead: (link: string) =>
      `Vols afegir un servidor de reserva? No et cal el certificat d’este servidor. Obri esta adreça (${link}) i accepta l’avís del navegador.`,
    intro: (spare: boolean) =>
      `${spare ? "En els altres casos, instal·la" : "Instal·la"} el certificat de Waitron abans d’introduir contrasenyes o dades sensibles en este lloc web.`,
    remove: "Elimina el certificat anterior d’este servidor",
    removeIntro:
      "Si ja has instal·lat un certificat de Waitron en este dispositiu, compara’l amb l’anterior que veus davall. Si el nom o l’empremta no coincidixen, deixa’l com està.",
    reopen: "Després, tanca del tot el navegador i torna a obrir esta pàgina.",
    removeFirst: "Seguix les instruccions del pas 1 per a eliminar el certificat.",
    managed:
      "Fes estos passos als ajustos del dispositiu. Els noms dels menús varien segons la versió. Si el dispositiu bloqueja la instal·lació, utilitza’n un del local que la permeta.",
    downloadHelp: (filename: string) =>
      `Si el navegador et demana que confirmes la baixada, tria <strong>Conserva</strong> o <strong>Baixa</strong> per a guardar el fitxer. Si la baixada no comença, elimina el fitxer <code>${filename}</code> anterior de les baixades i torna-ho a provar.`,
    unavailable:
      "Este servidor no té cap certificat per a baixar. Un avís de certificat indica que no s’ha pogut verificar la connexió. Esta pàgina no pot substituir un certificat instal·lat per separat. Si vas baixar el certificat abans de reinstal·lar el servidor, pot ser que ja no siga vàlid.",
    open: "Obri Waitron",
    openHelp:
      'Obri Waitron amb l’enllaç de davall i comprova la barra d’adreces. Si encara hi diu <span class="warning-words">No és segur</span>, torna ací i comença de nou pel pas 1.',
    qr: "Obri esta pàgina en un altre dispositiu",
  },
  en: {
    title: "Waitron — connect to this box",
    heading: "Connect securely to this Waitron box",
    spareLead: (link: string) =>
      `Adding a spare? You don't need this box's certificate: open this address (${link}) and accept your browser's warning.`,
    intro: (spare: boolean) =>
      `${spare ? "Otherwise, you" : "You"} need to install the Waitron secure certificate before entering passwords and sensitive information into this website:`,
    remove: "Remove this box’s previous certificate",
    removeIntro:
      "If you have installed a Waitron certificate on this device before, compare it with the previous certificate below. If the name or fingerprint differs, leave that entry alone.",
    findDevice:
      "Find your device in step 3 — each one's steps begin with how to remove an old certificate.",
    reopen: "Then quit your browser completely and reopen this page.",
    removeFirst: "Follow the removal instructions in step 1.",
    managed:
      "These steps use your device's own settings, with no terminal. Menu names vary by version. If installation is blocked, use a venue device that permits it.",
    install: "Install it on your device",
    otherDevices: "Using a different device?",
    get: "Get the certificate",
    download: "Download the certificate",
    downloadHelp: (filename: string) =>
      `Your browser may ask you to confirm the download — choose <strong>Keep</strong> or <strong>Download</strong>, or the file never reaches the disk. If the download does not start, delete the old <code>${filename}</code> from your downloads and try again.`,
    unavailable:
      "This box has no certificate to download. A certificate warning means the connection could not be verified. This page cannot replace a separately installed certificate. A certificate downloaded before a re-image may no longer apply.",
    open: "Open Waitron",
    openHelp:
      'Open Waitron with the link below, then check the address bar of the page it opens. If that still shows <span class="warning-words">Not secure</span>, come back here and start again from step 1.',
    qr: "Open this page on another device",
  },
  es: {
    title: "Waitron. Conéctate a este servidor",
    heading: "Conéctate de forma segura a este servidor Waitron",
    spareLead: (link: string) =>
      `¿Vas a añadir un servidor de reserva? No necesitas el certificado de este servidor. Abre esta dirección (${link}) y acepta el aviso del navegador.`,
    intro: (spare: boolean) =>
      `${spare ? "En los demás casos, instala" : "Instala"} el certificado de Waitron antes de introducir contraseñas o datos sensibles en este sitio.`,
    remove: "Elimina el certificado anterior de este servidor",
    removeIntro:
      "Si ya instalaste un certificado de Waitron en este dispositivo, compáralo con el certificado anterior que se muestra abajo. Si el nombre o la huella no coinciden, deja esa entrada como está.",
    findDevice:
      "Busca tu dispositivo en el paso 3. Sus instrucciones empiezan por cómo eliminar el certificado anterior.",
    reopen: "Después, cierra por completo el navegador y vuelve a abrir esta página.",
    removeFirst: "Sigue las instrucciones para eliminar el certificado del paso 1.",
    managed:
      "Sigue estos pasos en los ajustes del dispositivo. Los nombres de los menús varían según la versión. Si el dispositivo impide instalar el certificado, usa otro del local que lo permita.",
    install: "Instala el certificado en tu dispositivo",
    otherDevices: "¿Usas otro dispositivo?",
    get: "Obtén el certificado",
    download: "Descargar el certificado",
    downloadHelp: (filename: string) =>
      `Si el navegador te pide confirmar la descarga, elige <strong>Conservar</strong> o <strong>Descargar</strong> para guardar el archivo. Si la descarga no empieza, elimina el archivo <code>${filename}</code> anterior de tus descargas y vuelve a intentarlo.`,
    unavailable:
      "Este servidor no tiene ningún certificado para descargar. Un aviso del certificado significa que no se ha podido verificar la conexión. Esta página no puede sustituir un certificado que se instaló por separado. Si descargaste el certificado antes de reinstalar el servidor, puede que ya no sirva.",
    open: "Abre Waitron",
    openHelp:
      'Abre Waitron con el enlace de abajo y comprueba la barra de direcciones de la página que se abre. Si sigue mostrando <span class="warning-words">No es seguro</span>, vuelve aquí y empieza por el paso 1.',
    qr: "Abre esta página en otro dispositivo",
  },
};
