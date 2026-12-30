# Passa a vendes reals

Quan acabis de practicar, el teu servidor de preparació es converteix en el restaurant de debò des del Tauler. Es queden els productes, les taules, les caixes i el personal, i s’esborra tot el que vas vendre per practicar. Fes-ho amb el local tancat, perquè les caixes s’aturen mentre el servidor es reinicia.

Si el servidor està connectat a Waitron Cloud, continua connectat. Els codis QR impresos de les teves cartes deixen de funcionar mentre el servidor es reinicia i es torna a connectar, i després obren un altre cop les mateixes cartes.

## Abans de passar a En servei {#before-you-start}

Només ho pot fer un administrador que tingui una adreça electrònica al seu compte. En mode segur, Waitron no pot passar a En servei. Tria **Passa a En servei** a la barra superior del Tauler.

La pàgina mostra el nom o raó social i el NIF que portaran les teves factures i el certificat amb què s’envien les vendes a l’AEAT. Si el nom o el NIF no són correctes, tria **Canvia** i escriu els correctes. Si el servidor té un certificat, un NIF nou necessita **Valida el certificat** abans de desar. Si el certificat instal·lat és d’una empresa amb un altre NIF, tria **Substitueix el certificat**, obre el teu i escriu-hi el teu NIF. Per fer servir un altre certificat, tria **Substitueix el certificat**, o **Instal·la el certificat** si el servidor no en té cap. Tots obren [la mateixa finestra que Ajustos del local](aeat-certificate.md#dashboard-check). Si el servidor no pot fer servir el certificat, la pàgina diu per què, i **Passa a En servei** apareix quan n’instal·les un que funciona.

**Restaurants que comparteixen NIF.** A la pàgina, activa **Un altre local fa servir aquest mateix NIF** i escriu fins a 6 lletres o xifres a **Les teves factures comencen per**, per exemple, B2. Si ja les vas escriure a Preparació, hi apareixen posades. Fes-ne servir unes de diferents per a cada restaurant; només un pot deixar l’opció desactivada. Si no, dos servidors poden fer servir els mateixos números de factura, i l’AEAT rebutja les factures d’un dels restaurants. Si Waitron Cloud troba un altre local amb el mateix NIF al teu compte, la pàgina activa l’opció. T’avisa si aquell local ja fa servir les teves lletres o si tots dos deixeu l’opció desactivada. La comprovació no inclou altres comptes i depèn que Waitron Cloud respongui. També pot passar per alt lletres repetides si un altre local encara és a Preparació i no ha premut **Passa a En servei**, o si un servidor en servei encara no ha comunicat les seves lletres. Revisa el que has escrit abans de triar **Passa a En servei**, perquè amb el servidor en servei ja no es pot canviar.

**Restaurants amb les mateixes lletres, o sense.** Passa’ls a En servei d’un en un. No triïs **Passa a En servei** en un servidor mentre un altre dels seus estigui passant a En servei, s’estigui configurant o restaurant, estigui prenent el relleu del principal o estigui [recuperant una identitat de facturació en conflicte](box-status.md#invoice-conflict). Obre la pàgina **Passa a En servei** només quan aquell servidor hagi acabat. Si aleshores ja la tenies oberta, torna-la a carregar.

## Què s’esborra i què es queda {#what-stays}

S’esborren per sempre totes les vendes, les comandes obertes, les reserves, les hores treballades i les compres de Preparació, incloses les reserves futures. Si creus que les voldràs tornar a veure, [descarrega abans una còpia de seguretat](backups.md#download) i desa-la amb el seu [paquet de recuperació](backups.md#recovery-pack). Amb aquesta còpia es restaura un servidor de preparació, no el teu restaurant de debò.

Es queden:

- Els productes, les cartes, les taules i els horaris d’obertura.
- Els usuaris, amb les mateixes contrasenyes, PIN i claus d’accés, i els torns des d’avui. Tothom menys tu torna a iniciar la sessió.
- Les caixes i les impressores. No cal tornar-les a vincular.
- Els lectors de targetes SumUp.
- La configuració del teu servidor de correu i de les còpies de seguretat.

**Stripe no es queda.** Si el fas servir, els teus lectors de targetes deixen de funcionar fins que [tornis a configurar Stripe](modules.md#set-up) i els afegeixis.

## Passa a En servei {#go-live}

Marca **Entenc que no es pot desfer**, tria **Passa a En servei** i confirma que ets tu si t’ho demana. Llavors la pàgina mostra tres passos:

- **S’està comprovant el teu certificat amb l’Agència Tributària**.
- **S’està configurant el restaurant En servei**. El servidor prepara els seus números de factura des que obres la pàgina **Passa a En servei**. Si tries **Passa a En servei** abans que passin uns dos minuts i mig, aquest pas espera el temps que falti. El que venguin les caixes mentrestant encara és de pràctica i també s’esborra.
- **S’està reiniciant el servidor**. Les caixes tornen a funcionar quan torna el servidor.

Deixa el servidor encès i la pàgina oberta. Si la tanques, el servidor continua igualment: tria **Passant a En servei** a la barra superior del Tauler per veure on és.

Si el servidor no pot comprovar l’hora per internet, la pàgina mostra la seva hora al costat de la del teu dispositiu. Si totes dues són correctes, tria **Confirma l’hora**. En aquest cas, els dos minuts i mig comencen a comptar quan tries **Passa a En servei**.

Quan la pàgina diu que el teu restaurant ja està En servei, totes les vendes són reals i s’envien a l’AEAT.

## Desa el paquet de recuperació {#save-pack}

Tria de seguida **Següent: paquet de recuperació** i descarrega, imprimeix o copia el paquet. El necessites per obrir les còpies de seguretat, així que desa’l en un lloc segur, lluny del servidor. Guarda també el que tenies a Preparació, perquè obre les còpies anteriors. Després tria **Ves al Tauler**.

Si vas sortir sense desar-lo, obre **Visió general** i, a **Pendent de fer**, tria **Descarrega un paquet de recuperació nou**. La mateixa llista mostra què més falta, com ara connectar Stripe.

## Si falla {#if-it-fails}

No es perd res de Preparació, i la pàgina diu per què ha fallat si el servidor ho sap. Tria el botó que ofereix per a aquella causa o **Torna a començar**, o tria **Torna a Preparació** per continuar practicant. Si el servidor ja havia aturat les caixes i no les ha pogut tornar a obrir, no poden vendre fins que triïs **Torna a Preparació**.

Si l’Agència Tributària ha rebutjat el teu certificat i creus que ara l’acceptaria, tria **Valida el certificat**, al costat del certificat a la pàgina **Passa a En servei**, per tornar-li-ho a preguntar.

Si el servidor es reinicia però el restaurant En servei no s’obre, el servidor mostra una pàgina pròpia. Si ofereix **Torna a Preparació**, tria-ho i introdueix el correu i la contrasenya d’un administrador o la clau mestra. Si diu que el canvi entre Preparació i En servei no ha acabat, tria **Torna-ho a provar**. Un cop obert el restaurant En servei, no hi ha marxa enrere.

## Passa a En servei en un altre servidor {#another-box}

Fes-ho així si el restaurant de debò ha de funcionar en una altra màquina. Exportes la configuració amb què has practicat, la importes en un servidor buit i comences a vendre-hi. Fes-ho quan tinguis el local tancat.

Tingues a mà:

- Un servidor buit. Si només en tens un, el pots [restablir](servers.md#reset-this-box) després de descarregar l’exportació. Aleshores se n’esborren les dades de pràctica i les seves caixes deixen de funcionar fins que les tornis a vincular.
- El fitxer del certificat per a l’AEAT i la seva contrasenya. Consulta [Tria un certificat que puguis fer servir durant la configuració](aeat-certificate.md).
- Si fas servir el teu propi servidor de correu, tingues a mà el nom, l’usuari i la contrasenya. L’exportació no els inclou. Consulta [Configura un servidor de correu](email.md#set-up).

Abans de continuar, desa en un altre lloc una còpia de seguretat completa del servidor de preparació i el seu [paquet de recuperació](backups.md#recovery-pack). Amb tots dos pots [restaurar la còpia](backup-recovery.md#source) en un servidor buit i tornar a començar.

Per fer aquesta còpia, [descarrega-la](backups.md#download) des del tauler del servidor de preparació i conserva el fitxer en un altre dispositiu.

Cloud pot negar-se a connectar el servidor nou, per exemple amb **Aquesta sol·licitud no està disponible.** Pot passar si el servidor de preparació té una ubicació de còpies desada a Waitron Cloud, encara que hagis desactivat aquestes còpies. En aquest cas, el local encara no es pot connectar i les seves cartes en línia continuen al servidor de preparació. Si aquest servidor està connectat a Cloud, fes servir un segon servidor en lloc de restablir-lo: després de restablir-lo, les seves cartes queden tancades fins que connectis la configuració nova.

## Exporta la teva configuració {#export}

Al servidor de preparació, acaba els canvis i descarrega una [exportació de la configuració](backups.md#configuration-export). El que canviïs després en aquest servidor no és al fitxer.

Si el servidor està connectat a Waitron Cloud, descarrega l’exportació mentre encara ho estigui i abans de restablir-lo. Només així el fitxer conserva l’adreça web dels codis QR impresos de les teves cartes. Deixa engegat el servidor de preparació perquè les seves cartes continuïn obertes fins que connectis el nou.

L’exportació no inclou les vendes, els dispositius vinculats i la impressora que fa servir cadascun, les dades del proveïdor de targetes i del servidor de correu, la connexió amb Cloud ni la configuració de les còpies de seguretat.

## Configura el servidor nou {#set-up}

**Restaurants que comparteixen NIF.** A **El teu local**, activa **Un altre local fa servir aquest mateix NIF** i escriu fins a 6 lletres o xifres a **Les teves factures comencen per**, per exemple, B2. Fes-ne servir unes de diferents per a cada restaurant; només un pot deixar l’opció desactivada. Si no, dos servidors poden fer servir els mateixos números de factura, i l’AEAT rebutja les factures d’un dels restaurants. La configuració no ho pot comprovar: revisa el que has escrit abans de triar **Activa aquest servidor**, perquè amb el servidor en servei ja no es pot canviar.

**Restaurants amb les mateixes lletres, o sense.** Configura’ls d’un en un. No configuris un servidor mentre un altre dels seus s’estigui configurant o restaurant, estigui passant a En servei, estigui prenent el relleu del principal o estigui [recuperant una identitat de facturació en conflicte](box-status.md#invoice-conflict). Obre la pàgina de configuració només quan aquell servidor hagi acabat. Si aleshores ja la tenies oberta, torna-la a carregar i omple-la una altra vegada, o espera tres minuts des que acabi l’altre servidor abans de triar **Activa aquest servidor**.

Connecta el servidor nou a la xarxa del local i engega’l. Mentre el de preparació estigui engegat, `waitron.local` pot obrir aquell, així que fes servir l’adreça amb números que mostra la pantalla del nou, com ara `http://192.168.1.21/setup/trust`. Un servidor que has restablert es continua obrint a `waitron.local`.

A la pàgina del certificat del servidor nou pot aparèixer l’avís «Si el local ja fa servir Waitron per a vendes reals, no instal·lis aquest certificat.» Les vendes del servidor de preparació són de prova. Comprova que l’adreça és la del servidor nou, instal·la’n el certificat i continua.

Tria **Inicia un restaurant nou**. Si la configuració ha trobat el servidor de preparació, ofereix primer **Uneix-te com a servidor de reserva**: no triïs aquesta opció. **Inicia un restaurant nou** és a sota, a **Altres opcions**. Activa **Entenc que no es pot desfer** i confirma-ho. Des d’aquell moment, aquest servidor envia totes les vendes a l’AEAT.

A **Importa una configuració**, tria el fitxer, introdueix-ne la contrasenya i tria **Revisa la configuració**. Tria **Mateix NIF** si ha d’emetre les factures la mateixa empresa, o **NIF nou** si les ha d’emetre una altra. Després omple les dades del teu compte, comprova les dades del local i afegeix el certificat. Si fas servir el teu propi servidor de correu, introdueix-ne les dades i tria **Envia un missatge de prova**. Revisa el resum, tria **Activa aquest servidor** i mantén la pàgina oberta fins que acabi. Si et pregunta si l’hora és correcta, comprova-la i respon.

Fins que el servidor pugui [enviar correus](email.md#set-up), imprimeix els rebuts i les factures. Les invitacions al personal i els missatges per restablir contrasenyes no es poden enviar per correu.

Desa el [paquet de recuperació](backups.md#recovery-pack) nou. El del servidor de preparació no obre les còpies del nou.

## Si el servidor de preparació feia servir Waitron Cloud {#connect-cloud}

Salta’t aquest apartat si no t’has connectat mai a Cloud. Serveix si vas triar **Mateix NIF** i vas descarregar l’exportació amb el servidor de preparació connectat. Si no, els codis QR impresos no es conserven i el servidor nou es connecta a Cloud com un local nou.

Les cartes importades que estaven en línia conserven els codis QR impresos, tret que les eliminis o en canviïs l’adreça.

L’últim pas, **Connecta aquest local**, no es pot desfer. Quan el triïs:

- El servidor de preparació perd l’accés a Cloud.
- Les seves còpies de seguretat a Waitron Cloud s’eliminen al cap de 30 dies.
- Els codis QR de les teves cartes deixen de funcionar uns minuts. Després obren les cartes del servidor nou.

Al servidor nou, obre **Sistema → Serveis al núvol**, tria **Connecta’t a Cloud** i després **Obre Cloud**. Inicia sessió amb el compte de Cloud propietari del local, comprova que Cloud mostra el local correcte i tria **Aprobar este local** (en anglès, **Approve this venue**). Si Cloud et demana que verifiquis la identitat, torna a triar-ho després.

De nou al servidor, tria **Comprova la connexió**. Comprova el negoci i tria **Connecta aquest local**. Al cap d’uns minuts, escaneja un codi QR imprès amb un mòbil per veure que s’obre la carta. Pot ser que el servidor continuï dient una estona que l’adreça pública encara no està llesta.

Al cap d’un minut, més o menys, si el servidor de preparació està engegat i té internet, la seva pàgina **Serveis al núvol** diu **Aquest restaurant ja ven en un altre servidor.** Les seves caixes mostren [el mateix avís](till-notices.md#notices).

## Apaga el servidor de preparació {#switch-off}

Salta’t aquest apartat si has restablert el teu únic servidor.

Les caixes vinculades al servidor de preparació continuen cobrant vendes de pràctica, encara que el nou ja estigui en marxa. Si el servidor nou ha ocupat el seu lloc a Cloud, mostren l’avís anterior. Si no, la pantalla de comanda no ho indica. En tots dos casos, **Efectiu** i **Un altre datàfon** mostren **Preparació** al costat del títol. El tiquet porta sempre la marca de document de prova. No són vendes reals i no arriben a l’AEAT. Apaga aquest servidor abans de vincular cap caixa amb el nou i no el tornis a engegar. Al cap de pocs minuts, `waitron.local` obre el servidor nou.

## Abans de la primera venda real {#before-first-sale}

Repassa aquesta llista al tauler del servidor nou.

- **Cartes:** les cartes que vas publicar durant la preparació arriben publicades, amb els mateixos preus, i les versions programades conserven la data. A **Cartes**, busca les que estiguin marcades com a **Sense publicar**: les caixes no les ofereixen. Obre cadascuna de les que vulguis fer servir, tria **Revisa i publica** i després **Publica ara**.
- **Horari:** obre **Calendari** i comprova l’horari de les quatre [temporades](opening-hours.md#seasons). Si no el vas canviar durant la preparació, és de 10:00 a mitjanit, cada dia.
- **Impressores:** les impressores USB, Bluetooth i de xarxa continuen activades o desactivades, tal com estaven. Si el servidor nou és una altra màquina, connecta-hi les impressores USB i torna a aparellar les Bluetooth. Segueix [Després d’importar una configuració](printers.md#after-import), que també explica què cal fer amb els agents d’impressió d’altres dispositius i les impressores d’oficina (A4). Després comprova a **Estacions de preparació** que cada estació té una impressora o una pantalla. Un plat enviat a una estació sense cap de les dues no arriba a la cuina. Finalment, obre **Impressores** i tria **Imprimeix una pàgina de prova** al menú de la fila de cada impressora que facis servir.
- **Dispositius:** a cada caixa, mòbil i tauleta, [instal·la el certificat del servidor nou](table-service.md#certificate-trust) i [vincula el dispositiu](devices.md#add-a-device). Després comprova a **Dispositius** quina impressora fa servir cada caixa. Si has restablert el mateix servidor, el certificat no ha canviat i només cal que els vinculis.
- **Personal:** tret del teu, els comptes importats encara no poden iniciar sessió. Primer comprova que el servidor pot [enviar correus](email.md#set-up). A **Usuaris**, tria **Activa i envia una invitació** al menú **⋮** de cada persona. Consulta [Accés al compte](staff.md#account-access).
- **Targetes:** [configura el teu proveïdor de targetes](modules.md#set-up) i afegeix els lectors.
- **Compte bancari:** si vas triar **NIF nou** i tanques comptes amb un pagament ajornat, [introdueix el compte bancari del negoci](table-service.md#business-details).
- **Hora:** si la caixa diu que els cobraments esperen l’hora del servidor, [confirma-la](box-status.md#clock-waiting).
- **Còpies de seguretat:** obre **Còpies de seguretat** i comprova que [estan activades](backups.md#archives). Una còpia del servidor de preparació restaura un servidor de preparació, no el teu restaurant real.
