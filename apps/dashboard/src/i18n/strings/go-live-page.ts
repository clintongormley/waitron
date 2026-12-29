import type { StringKey } from "../strings.js";

type GoLiveWords = Partial<Record<StringKey, string>>;

export const catalanGoLivePage: GoLiveWords = {
  "go_live.title": "Passa a En servei",
  "go_live.lead": "En servei, totes les vendes són reals i s’envien a Hisenda a nom de:",
  "go_live.change": "Canvia-ho a Ajustos del local",
  "go_live.changes": "Què canvia",
  "go_live.deleted":
    "S’esborren totes les vendes, reserves, hores treballades i compres de la instal·lació de preparació, incloses les reserves futures.",
  "go_live.stays":
    "Els teus productes, taules, caixes i personal es queden. Els PIN i les contrasenyes no canvien.",
  "go_live.stripe":
    "Els teus lectors de targetes deixen de funcionar fins que tornis a connectar Stripe.",
  "go_live.understand": "Entenc que no es pot desfer",
  "go_live.not_started": "El pas a En servei no ha començat. No ha canviat res.",
  "fresh_sign_in.go_live_authenticator_required":
    "Introdueix el codi actual de l’autenticador. Els codis de recuperació no permeten passar a En servei.",
};

export const valencianGoLivePage: GoLiveWords = {
  "go_live.stripe":
    "Els teus lectors de targetes deixen de funcionar fins que tornes a connectar Stripe.",
  "fresh_sign_in.go_live_authenticator_required":
    "Introduïx el codi actual de l’autenticador. Els codis de recuperació no permeten passar a En servei.",
};

export const galicianGoLivePage: GoLiveWords = {
  "go_live.title": "Pasa a En servizo",
  "go_live.lead":
    "En servizo, todas as vendas son reais e envíanse á Axencia Tributaria a nome de:",
  "go_live.change": "Cámbiao en Axustes do local",
  "go_live.changes": "Que cambia",
  "go_live.deleted":
    "Bórranse todas as vendas, reservas, horas traballadas e compras da instalación de preparación, incluídas as reservas futuras.",
  "go_live.stays":
    "Os teus produtos, mesas, caixas e persoal quedan. Os PIN e os contrasinais non cambian.",
  "go_live.stripe":
    "Os teus lectores de tarxetas deixan de funcionar ata que volvas conectar Stripe.",
  "go_live.understand": "Entendo que non se pode desfacer",
  "go_live.not_started": "O paso a En servizo non comezou. Non cambiou nada.",
  "fresh_sign_in.go_live_authenticator_required":
    "Introduce o código actual da aplicación de autenticación. Os códigos de recuperación non permiten pasar a En servizo.",
};

export const basqueGoLivePage: GoLiveWords = {
  "go_live.title": "Pasatu Zerbitzuan modura",
  "go_live.lead":
    "Zerbitzuan moduan, salmenta guztiak benetakoak dira, eta izen honekin bidaltzen dira Zerga Agentziara:",
  "go_live.change": "Aldatu Lokalaren ezarpenak orrian",
  "go_live.changes": "Zer aldatzen da",
  "go_live.deleted":
    "Prestaketako instalazioko salmenta, erreserba, lan-ordu eta erosketa guztiak ezabatzen dira, etorkizuneko erreserbak barne.",
  "go_live.stays":
    "Zure produktuak, mahaiak, kutxak eta langileak gorde egiten dira. PINak eta pasahitzak ez dira aldatzen.",
  "go_live.stripe":
    "Zure txartel-irakurgailuek ez dute funtzionatuko Stripe berriro konektatu arte.",
  "go_live.understand": "Ulertzen dut ezin dela atzera egin",
  "go_live.not_started": "Zerbitzuan modurako aldaketa ez da hasi. Ez da ezer aldatu.",
  "fresh_sign_in.go_live_authenticator_required":
    "Idatzi autentifikazio-aplikazioaren uneko kodea. Berreskuratze-kodeekin ezin da Zerbitzuan modura pasatu.",
};
