# Passa a vendes reals

Un servidor de preparació no es convertix en un de real. Per a obrir el restaurant de veritat, exporta la configuració amb què has practicat, importa-la en un servidor buit i comença a vendre-hi. Fes-ho quan tingues el local tancat.

## Abans de començar {#before-you-start}

Tin a mà:

- Un servidor buit. Si només en tens un, el pots [restablir](servers.md#reset-this-box) després de descarregar l’exportació. Aleshores se n’esborren les dades de pràctica i les seues caixes deixen de funcionar fins que les tornes a vincular.
- El fitxer del certificat per a l’AEAT i la seua contrasenya. Consulta [Tria un certificat que pugues fer servir durant la configuració](aeat-certificate.md).
- El nom, l’usuari i la contrasenya del teu servidor de correu. L’exportació no els inclou. Consulta [Configura un servidor de correu](email.md#set-up).

Abans de continuar, guarda en un altre lloc una còpia de seguretat completa del servidor de preparació i el seu [paquet de recuperació](backups.md#recovery-pack). Amb els dos pots [restaurar la còpia](backup-recovery.md#source) en un servidor buit i tornar a començar.

- **Si no has configurat mai les còpies de seguretat:** obri **Sistema → Estat del servidor**, tria **Apaga este servidor** i confirma-ho amb la teua contrasenya. Tria **Descarrega la còpia comprovada** i després **Cancel·la i reprén la faena**. Fins aleshores, el servidor no ven.
- **En els altres casos, o si no hi ha el botó Apaga este servidor:** comprova que les [còpies programades](backups.md#archives) estan activades i van a un emmagatzematge fora del servidor. A **Còpies de seguretat**, tria **Fes una còpia ara** i espera que la pàgina mostre la còpia nova fora del servidor.

Cloud pot negar-se a connectar el servidor nou, per exemple amb **Esta sol·licitud no està disponible.** Pot passar si el servidor de preparació té una ubicació de còpies guardada a Waitron Cloud, encara que hages desactivat eixes còpies. En eixe cas, el local encara no es pot connectar i les seues cartes en línia continuen al servidor de preparació. Si eixe servidor està connectat a Cloud, utilitza un segon servidor en lloc de restablir-lo: després de restablir-lo, les seues cartes queden tancades fins que connectes la configuració nova.

## Exporta la teua configuració {#export}

Al servidor de preparació, acaba els canvis i descarrega una [exportació de la configuració](backups.md#configuration-export). El que canvies després en este servidor no és al fitxer.

Si el servidor està connectat a Waitron Cloud, descarrega l’exportació mentres encara ho estiga i abans de restablir-lo. Només així el fitxer conserva l’adreça web dels codis QR impresos de les teues cartes. Deixa encés el servidor de preparació perquè les seues cartes continuen obertes fins que connectes el nou.

L’exportació no inclou les vendes, els dispositius vinculats i la impressora que utilitza cadascun, les dades del proveïdor de targetes i del servidor de correu, la connexió amb Cloud ni la configuració de les còpies de seguretat.

## Configura el servidor nou {#set-up}

**Un restaurant cada vegada.** Si diversos restaurants compartixen NIF, no configures un servidor mentres un altre dels seus s’estiga configurant o restaurant, estiga prenent el relleu del principal o estiga [recuperant una identitat de facturació en conflicte](box-status.md#invoice-conflict). Obri la pàgina de configuració només quan eixe servidor haja acabat. Si aleshores ja la tenies oberta, torna-la a carregar i ompli-la una altra vegada, o espera tres minuts des que acabe l’altre servidor abans de triar **Activa este servidor**. Si no, dos servidors poden utilitzar els mateixos números de factura, i l’AEAT rebutja les factures d’un dels restaurants.

Connecta el servidor nou a la xarxa del local i encén-lo. Mentres el de preparació estiga encés, `waitron.local` pot obrir aquell, així que utilitza l’adreça amb números que mostra la pantalla del nou, com ara `http://192.168.1.21/setup/trust`. Un servidor que has restablit es continua obrint a `waitron.local`.

En la pàgina del certificat del servidor nou pot aparéixer l’avís «Si el local ja usa Waitron per a vendes reals, no instal·les este certificat.» Les vendes del servidor de preparació són de prova. Comprova que l’adreça és la del servidor nou, instal·la’n el certificat i continua.

Tria **Inicia un restaurant nou**. Si la configuració ha trobat el servidor de preparació, oferix primer **Unix-te com a servidor de reserva**: no tries esta opció. **Inicia un restaurant nou** és davall, a **Altres opcions**. Activa **Entenc que no es pot desfer** i confirma-ho. Des d’aquell moment, este servidor envia totes les vendes a l’AEAT.

A **Importa una configuració**, tria el fitxer, introduïx-ne la contrasenya i tria **Revisa la configuració**. Tria **Mateix NIF** si ha d’emetre les factures la mateixa empresa, o **NIF nou** si les ha d’emetre una altra. Després ompli les dades del teu compte, comprova les dades del local, afig el certificat, introduïx el servidor de correu i tria **Envia un missatge de prova**. Revisa el resum, tria **Activa este servidor** i mantín la pàgina oberta fins que acabe. Si et pregunta si l’hora és correcta, comprova-la i respon.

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
- **Personal:** excepte el teu, els comptes importats encara no poden iniciar sessió. A **Usuaris**, tria **Activa i envia una invitació** al menú **⋮** de cada persona. Consulta [Accés al compte](staff.md#account-access).
- **Targetes:** [configura el teu proveïdor de targetes](modules.md#set-up) i afig els lectors.
- **Compte bancari:** si vas triar **NIF nou** i tanques comptes com a pagament ajornat, [introduïx el compte bancari del negoci](table-service.md#business-details).
- **Hora:** si la caixa diu que els cobraments esperen l’hora del servidor, [confirma-la](box-status.md#clock-waiting).
- **Còpies de seguretat:** obri **Còpies de seguretat** i comprova que [estan activades](backups.md#archives). Una còpia del servidor de preparació restaura un servidor de preparació, no el teu restaurant real.
