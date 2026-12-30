# Passa a vendes reals

Quan acabes de practicar, el teu servidor de preparació es convertix en el restaurant de veritat des del Tauler. Es queden els productes, les taules, les caixes i el personal, i s’esborra tot el que vas vendre per a practicar. Fes-ho amb el local tancat, perquè les caixes es paren mentres el servidor es reinicia.

Si el servidor està connectat a Waitron Cloud, continua connectat. Els codis QR impresos de les teues cartes deixen de funcionar mentres el servidor es reinicia i es torna a connectar, i després obrin una altra vegada les mateixes cartes.

## Abans de passar a En servei {#before-you-start}

Només ho pot fer un administrador que tinga una adreça electrònica al seu compte. En mode segur, Waitron no pot passar a En servei. Tria **Passa a En servei** a la barra superior del Tauler.

La pàgina mostra el nom o raó social i el NIF que portaran les teues factures i el certificat amb què s’envien les vendes a l’AEAT. Si el nom o el NIF no són correctes, tria **Canvia** i escriu els correctes. Si el servidor té un certificat, un NIF nou necessita **Valida el certificat** abans de guardar. Si el certificat instal·lat és d’una empresa amb un altre NIF, tria **Substituïx el certificat**, obri el teu i escriu-hi el teu NIF. Per a usar un altre certificat, tria **Substituïx el certificat**, o **Instal·la el certificat** si el servidor no en té cap. Tots obrin [la mateixa finestra que Ajustos del local](aeat-certificate.md#dashboard-check). Si el servidor no pot usar el certificat, la pàgina diu per què, i **Passa a En servei** apareix quan n’instal·les un que funciona.

**Restaurants que compartixen NIF.** En la pàgina, activa **Un altre local fa servir este mateix NIF** i escriu fins a 6 lletres o xifres en **Les teues factures comencen per**, per exemple, B2. Si ja les vas escriure en Preparació, hi apareixen posades. Utilitza’n unes de diferents per a cada restaurant; només un pot deixar l’opció desactivada. Si no, dos servidors poden utilitzar els mateixos números de factura, i l’AEAT rebutja les factures d’un dels restaurants. Si Waitron Cloud troba un altre local amb el mateix NIF al teu compte, la pàgina activa l’opció. T’avisa si eixe local ja fa servir les teues lletres o si els dos deixeu l’opció desactivada. La comprovació no inclou altres comptes i depén que Waitron Cloud responga. També pot passar per alt lletres repetides si un altre local encara està en Preparació i no ha premut **Passa a En servei**, o si un servidor en servei encara no ha comunicat les seues lletres. Revisa el que has escrit abans de triar **Passa a En servei**, perquè amb el servidor en servei ja no es pot canviar.

**Restaurants amb les mateixes lletres, o sense.** Passa’ls a En servei d’un en un. No tries **Passa a En servei** en un servidor mentres un altre dels seus estiga passant a En servei, s’estiga configurant o restaurant, estiga prenent el relleu del principal o estiga [recuperant una identitat de facturació en conflicte](box-status.md#invoice-conflict). Obri la pàgina **Passa a En servei** només quan eixe servidor haja acabat. Si aleshores ja la tenies oberta, torna-la a carregar.

## Què s’esborra i què es queda {#what-stays}

S’esborren per a sempre totes les vendes, les comandes obertes, les reserves, les hores treballades i les compres de Preparació, incloses les reserves futures. Si creus que les voldràs tornar a vore, [descarrega abans una còpia de seguretat](backups.md#download) i guarda-la amb el seu [paquet de recuperació](backups.md#recovery-pack). Amb eixa còpia es restaura un servidor de preparació, no el teu restaurant de veritat.

Es queden:

- Els productes, les cartes, les taules i els horaris d’obertura.
- Els usuaris, amb les mateixes contrasenyes, PIN i claus d’accés, i els torns des de hui. Tots menys tu tornen a iniciar la sessió.
- Les caixes i les impressores. No cal tornar-les a vincular.
- Els lectors de targetes SumUp.
- La configuració del teu servidor de correu i de les còpies de seguretat.

**Stripe no es queda.** Si l’uses, els teus lectors de targetes deixen de funcionar fins que [tornes a configurar Stripe](modules.md#set-up) i els afiges.

## Passa a En servei {#go-live}

Marca **Entenc que no es pot desfer**, tria **Passa a En servei** i confirma que eres tu si t’ho demana. Llavors la pàgina mostra tres passos:

- **S’està comprovant el teu certificat amb l’Agència Tributària**.
- **S’està configurant el restaurant En servei**. El servidor prepara els seus números de factura des que obris la pàgina **Passa a En servei**. Si tries **Passa a En servei** abans que passen uns dos minuts i mig, este pas espera el temps que falte. El que venguen les caixes mentrestant encara és de pràctica i també s’esborra.
- **S’està reiniciant el servidor**. Les caixes tornen a funcionar quan torna el servidor.

Deixa el servidor encés i la pàgina oberta. Si la tanques, el servidor continua igualment: tria **Passant a En servei** a la barra superior del Tauler per a vore on és.

Si el servidor no pot comprovar l’hora per internet, la pàgina mostra la seua hora al costat de la del teu dispositiu. Si les dos són correctes, tria **Confirma l’hora**. En eixe cas, els dos minuts i mig comencen a comptar quan tries **Passa a En servei**.

Quan la pàgina diu que el teu restaurant ja està En servei, totes les vendes són reals i s’envien a l’AEAT.

## Guarda el paquet de recuperació {#save-pack}

Tria de seguida **Següent: paquet de recuperació** i descarrega, imprimix o copia el paquet. El necessites per a obrir les còpies de seguretat, així que guarda’l en un lloc segur, lluny del servidor. Guarda també el que tenies a Preparació, perquè obri les còpies anteriors. Després tria **Ves al Tauler**.

Si vas eixir sense guardar-lo, obri **Visió general** i, a **Pendent de fer**, tria **Descarrega un paquet de recuperació nou**. La mateixa llista mostra què més falta, com ara connectar Stripe.

## Si falla {#if-it-fails}

No es perd res de Preparació, i la pàgina diu per què ha fallat si el servidor ho sap. Tria el botó que oferix per a eixa causa o **Torna a començar**, o tria **Torna a Preparació** per a continuar practicant. Si el servidor ja havia parat les caixes i no les ha pogut tornar a obrir, no poden vendre fins que tries **Torna a Preparació**.

Si l’Agència Tributària ha rebutjat el teu certificat i creus que ara l’acceptaria, tria **Valida el certificat**, al costat del certificat en la pàgina **Passa a En servei**, per a tornar-li-ho a preguntar.

Si el servidor es reinicia però el restaurant En servei no s’obri, el servidor mostra una pàgina pròpia. Si oferix **Torna a Preparació**, tria-ho i introduïx el correu i la contrasenya d’un administrador o la clau mestra. Si diu que el canvi entre Preparació i En servei no ha acabat, tria **Torna-ho a provar**. Una vegada obert el restaurant En servei, no hi ha marxa arrere.

## Passa a En servei en un altre servidor {#another-box}

Fes-ho així si el restaurant de veritat ha de funcionar en una altra màquina. Exportes la configuració amb què has practicat, la importes en un servidor buit i comences a vendre-hi. Fes-ho quan tingues el local tancat.

Tin a mà:

- Un servidor buit. Si només en tens un, el pots [restablir](servers.md#reset-this-box) després de descarregar l’exportació. Aleshores se n’esborren les dades de pràctica i les seues caixes deixen de funcionar fins que les tornes a vincular.
- El fitxer del certificat per a l’AEAT i la seua contrasenya. Consulta [Tria un certificat que pugues fer servir durant la configuració](aeat-certificate.md).
- Si uses el teu propi servidor de correu, tin a mà el nom, l’usuari i la contrasenya. L’exportació no els inclou. Consulta [Configura un servidor de correu](email.md#set-up).

Abans de continuar, guarda en un altre lloc una còpia de seguretat completa del servidor de preparació i el seu [paquet de recuperació](backups.md#recovery-pack). Amb els dos pots [restaurar la còpia](backup-recovery.md#source) en un servidor buit i tornar a començar.

Per a fer eixa còpia, [descarrega-la](backups.md#download) des del tauler del servidor de preparació i conserva el fitxer en un altre dispositiu.

Cloud pot negar-se a connectar el servidor nou, per exemple amb **Esta sol·licitud no està disponible.** Pot passar si el servidor de preparació té una ubicació de còpies guardada a Waitron Cloud, encara que hages desactivat eixes còpies. En eixe cas, el local encara no es pot connectar i les seues cartes en línia continuen al servidor de preparació. Si eixe servidor està connectat a Cloud, utilitza un segon servidor en lloc de restablir-lo: després de restablir-lo, les seues cartes queden tancades fins que connectes la configuració nova.

## Exporta la teua configuració {#export}

Al servidor de preparació, acaba els canvis i descarrega una [exportació de la configuració](backups.md#configuration-export). El que canvies després en este servidor no és al fitxer.

Si el servidor està connectat a Waitron Cloud, descarrega l’exportació mentres encara ho estiga i abans de restablir-lo. Només així el fitxer conserva l’adreça web dels codis QR impresos de les teues cartes. Deixa encés el servidor de preparació perquè les seues cartes continuen obertes fins que connectes el nou.

L’exportació no inclou les vendes, els dispositius vinculats i la impressora que utilitza cadascun, les dades del proveïdor de targetes i del servidor de correu, la connexió amb Cloud ni la configuració de les còpies de seguretat.

## Configura el servidor nou {#set-up}

**Restaurants que compartixen NIF.** En **El teu local**, activa **Un altre local fa servir este mateix NIF** i escriu fins a 6 lletres o xifres en **Les teues factures comencen per**, per exemple, B2. Utilitza’n unes de diferents per a cada restaurant; només un pot deixar l’opció desactivada. Si no, dos servidors poden utilitzar els mateixos números de factura, i l’AEAT rebutja les factures d’un dels restaurants. La configuració no ho pot comprovar: revisa el que has escrit abans de triar **Activa este servidor**, perquè amb el servidor en servei ja no es pot canviar.

**Restaurants amb les mateixes lletres, o sense.** Configura’ls d’un en un. No configures un servidor mentres un altre dels seus s’estiga configurant o restaurant, estiga passant a En servei, estiga prenent el relleu del principal o estiga [recuperant una identitat de facturació en conflicte](box-status.md#invoice-conflict). Obri la pàgina de configuració només quan eixe servidor haja acabat. Si aleshores ja la tenies oberta, torna-la a carregar i ompli-la una altra vegada, o espera tres minuts des que acabe l’altre servidor abans de triar **Activa este servidor**.

Connecta el servidor nou a la xarxa del local i encén-lo. Mentres el de preparació estiga encés, `waitron.local` pot obrir aquell, així que utilitza l’adreça amb números que mostra la pantalla del nou, com ara `http://192.168.1.21/setup/trust`. Un servidor que has restablit es continua obrint a `waitron.local`.

En la pàgina del certificat del servidor nou pot aparéixer l’avís «Si el local ja usa Waitron per a vendes reals, no instal·les este certificat.» Les vendes del servidor de preparació són de prova. Comprova que l’adreça és la del servidor nou, instal·la’n el certificat i continua.

Tria **Inicia un restaurant nou**. Si la configuració ha trobat el servidor de preparació, oferix primer **Unix-te com a servidor de reserva**: no tries esta opció. **Inicia un restaurant nou** és davall, a **Altres opcions**. Activa **Entenc que no es pot desfer** i confirma-ho. Des d’aquell moment, este servidor envia totes les vendes a l’AEAT.

A **Importa una configuració**, tria el fitxer, introduïx-ne la contrasenya i tria **Revisa la configuració**. Tria **Mateix NIF** si ha d’emetre les factures la mateixa empresa, o **NIF nou** si les ha d’emetre una altra. Després ompli les dades del teu compte, comprova les dades del local i afig el certificat. Si uses el teu propi servidor de correu, introduïx-ne les dades i tria **Envia un missatge de prova**. Revisa el resum, tria **Activa este servidor** i mantín la pàgina oberta fins que acabe. Si et pregunta si l’hora és correcta, comprova-la i respon.

Fins que el servidor puga [enviar correus](email.md#set-up), imprimix els rebuts i les factures. Les invitacions al personal i els missatges per a restablir contrasenyes no es poden enviar per correu.

Guarda el [paquet de recuperació](backups.md#recovery-pack) nou. El del servidor de preparació no obri les còpies del nou.

## Si el servidor de preparació utilitzava Waitron Cloud {#connect-cloud}

Salta’t este apartat si no t’has connectat mai a Cloud. Serveix si vas triar **Mateix NIF** i vas descarregar l’exportació amb el servidor de preparació connectat. Si no, els codis QR impresos no es conserven i el servidor nou es connecta a Cloud com un local nou.

Les cartes importades que estaven en línia conserven els codis QR impresos, excepte que les elimines o en canvies l’adreça.

L’últim pas, **Connecta este local**, no es pot desfer. Quan el tries:

- El servidor de preparació perd l’accés a Cloud.
- Les seues còpies de seguretat a Waitron Cloud s’eliminen al cap de 30 dies.
- Els codis QR de les teues cartes deixen de funcionar uns minuts. Després obrin les cartes del servidor nou.

Al servidor nou, obri **Sistema → Serveis al núvol**, tria **Connecta’t a Cloud** i després **Obre Cloud**. Inicia sessió amb el compte de Cloud propietari del local, comprova que Cloud mostra el local correcte i tria **Aprobar este local** (en anglés, **Approve this venue**). Si Cloud et demana que verifiques la identitat, torna a triar-ho després.

De nou al servidor, tria **Comprova la connexió**. Comprova el negoci i tria **Connecta este local**. Al cap d’uns minuts, escaneja un codi QR imprés amb un mòbil per a vore que s’obri la carta. Pot ser que el servidor continue dient una estona que l’adreça pública encara no està llesta.

Al cap d’un minut, més o menys, si el servidor de preparació està engegat i té internet, la seua pàgina **Serveis al núvol** diu **Este restaurant ja ven en un altre servidor.** Les seues caixes mostren [el mateix avís](till-notices.md#notices).

## Apaga el servidor de preparació {#switch-off}

Salta’t este apartat si has restablit el teu únic servidor.

Les caixes vinculades al servidor de preparació continuen cobrant vendes de pràctica, encara que el nou ja estiga en marxa. Si el servidor nou ha ocupat el seu lloc a Cloud, mostren l’avís anterior. Si no, la pantalla de comanda no ho indica. En els dos casos, **Efectiu** i **Un altre datàfon** mostren **Preparació** al costat del títol. El tiquet porta sempre la marca de document de prova. No són vendes reals i no arriben a l’AEAT. Apaga eixe servidor abans de vincular cap caixa amb el nou i no el tornes a encendre. Al cap de pocs minuts, `waitron.local` obri el servidor nou.

## Abans de la primera venda real {#before-first-sale}

Repassa esta llista al tauler del servidor nou.

- **Cartes:** les cartes que vas publicar durant la preparació arriben publicades, amb els mateixos preus, i les versions programades conserven la data. A **Cartes**, busca les que estiguen marcades com a **Sense publicar**: les caixes no les oferixen. Obri cadascuna de les que vulgues utilitzar, tria **Revisa i publica** i després **Publica ara**.
- **Horari:** obri **Calendari** i comprova l’horari de les quatre [temporades](opening-hours.md#seasons). Si no el vas canviar durant la preparació, és de 10:00 a mitjanit, cada dia.
- **Impressores:** les impressores USB, Bluetooth i de xarxa continuen activades o desactivades, tal com estaven. Si el servidor nou és una altra màquina, connecta-hi les impressores USB i torna a aparellar les Bluetooth. Seguix [Després d’importar una configuració](printers.md#after-import), que també explica què cal fer amb els agents d’impressió d’altres dispositius i les impressores d’oficina (A4). Després comprova a **Estacions de preparació** que cada estació té una impressora o una pantalla. Un plat enviat a una estació sense cap de les dos no arriba a la cuina. Finalment, obri **Impressores** i tria **Imprimix una pàgina de prova** al menú de la fila de cada impressora que uses.
- **Dispositius:** a cada caixa, mòbil i tauleta, [instal·la el certificat del servidor nou](table-service.md#certificate-trust) i [vincula el dispositiu](devices.md#add-a-device). Després comprova a **Dispositius** quina impressora utilitza cada caixa. Si has restablit el mateix servidor, el certificat no ha canviat i només cal que els vincules.
- **Personal:** excepte el teu, els comptes importats encara no poden iniciar sessió. Primer comprova que el servidor pot [enviar correus](email.md#set-up). A **Usuaris**, tria **Activa i envia una invitació** al menú **⋮** de cada persona. Consulta [Accés al compte](staff.md#account-access).
- **Targetes:** [configura el teu proveïdor de targetes](modules.md#set-up) i afig els lectors.
- **Compte bancari:** si vas triar **NIF nou** i tanques comptes com a pagament ajornat, [introduïx el compte bancari del negoci](table-service.md#business-details).
- **Hora:** si la caixa diu que els cobraments esperen l’hora del servidor, [confirma-la](box-status.md#clock-waiting).
- **Còpies de seguretat:** obri **Còpies de seguretat** i comprova que [estan activades](backups.md#archives). Una còpia del servidor de preparació restaura un servidor de preparació, no el teu restaurant real.
