# Recupera el local des d’una còpia de seguretat

Conserva el paquet de recuperació de cada clau mestra que encara necessitis per obrir les còpies.

Tria carpetes separades per a les còpies programades i per a la còpia contínua. Cap de les dues no pot ser dins de
l’altra. Waitron fa servir les carpetes que tries sense afegir-hi cap carpeta per al local.

Un cop activades les còpies programades, tria **Fes una còpia ara** a **Còpies de seguretat** per fer una còpia a les
destinacions desades. Consulta’n el resultat a la mateixa pàgina. La còpia compta per al límit que has triat. Si el
límit és de dues, dues còpies manuals substitueixen les anteriors.

Reserva una carpeta per a cada còpia contínua. Si Waitron t’avisa que la carpeta conté una còpia que no pot fer
servir, tria **Canvia la ubicació** i indica una altra carpeta.

Pots compartir una carpeta de còpies programades entre servidors. Cadascun només esborra les seves còpies. Després d’una
restauració, tria una carpeta nova si vols conservar per sempre totes les còpies anteriors, perquè el servidor restaurat
les pot esborrar passats 90 dies, o abans si canvies quantes còpies vols conservar o quina antiguitat màxima poden
tenir. Si et cal més espai, gestiona tu les còpies d’altres servidors i els fitxers que Waitron no reconeix. Waitron no
els toca.

## Desbloqueja el servidor principal {#disk-unlock}

Si a la pantalla del servidor hi diu **Waitron necesita la clave maestra para arrancar**, escriu la clau mestra del paquet de recuperació amb el teclat
connectat al servidor. Pots separar els grups amb espais. Els caràcters es veuen a mesura que els escrius. Si la clau és incorrecta, pots tornar-ho a provar de seguida.

Si veus **Waitron no puede abrir el disco** i no hi ha cap camp per a la clau, recupera una còpia de seguretat.

Si falla la creació d’una clau nova mentre Waitron prepara el disc, conserva les dues claus.

## Si un altre servidor ha pres el relleu {#replaced-box}

El servidor de substitució és ara el principal del local. Deixa aquest servidor apagat.

Deixa apagat el servidor anterior fins i tot després de confirmar la substitució a Waitron Cloud. Tots dos poden acceptar vendes fins que l’anterior sàpiga que l’han substituït i s’aturi. Pot ser que no s’aturi mai tot sol si continua sense connexió, té un servidor de reserva, el desvincules, vincules el nou amb un codi o algun dels dos fa servir una versió anterior. Si restaures la mateixa còpia en dos servidors, el primer pot continuar acceptant vendes fins i tot després que confirmis la segona substitució.

Revisa els pagaments abans de tornar a cobrar. Un client pot haver pagat amb el mòbil sense que la venda consti al servidor anterior. El datàfon pot haver cobrat sense que s’imprimeixi el rebut. Els cobraments en efectiu posteriors a la còpia, les factures sense enviar i les comandes sense imprimir poden estar només al servidor anterior.

Per tornar a treballar amb aquest servidor, conserva la còpia més recent del servidor de substitució i apaga’l. En
aquest servidor, atura el servei de Waitron i executa l’ordre de restauració de l’apartat sobre les ordres de l’operador (`bin-restore.js`) de la
guia d’instal·lació. Fes servir les credencials que permeten obrir la còpia triada i autoritzar la restauració. Quan
l’ordre acabi correctament, torna a iniciar el servei.

Si l’ordre s’interromp, torna-la a executar abans d’iniciar el servei.

Abans d’afegir `--confirm-old-box-gone`, comprova que el servidor de substitució està apagat. Si fa temps que no envia
res a la ubicació de la còpia de seguretat, pot passar la comprovació encara que continuï funcionant.

Si només tens una còpia anterior al traspàs, perdràs tota la feina posterior. Si aquest servidor troba un
registre del traspàs, o no pot comprovar si n’hi ha cap, la configuració et demana que confirmis que el servidor de substitució està apagat
definitivament. El registre pot quedar després d’una restauració i et poden tornar a demanar la confirmació. A la
línia d’ordres cal autoritzar la recuperació amb la clau mestra i afegir `--confirm-successor-gone`. En un disc nou o
restablert pot ser que no hi hagi cap registre del traspàs.

Si aquest servidor va fer vendes entre el moment en què l’altre va prendre el relleu i el moment en què aquest es va
aturar, la còpia de l’altre servidor no les inclou. Després de la restauració només queden a la còpia de la base de
dades antiga que Waitron aparta. Conserva-la si hi pot haver vendes d’aquell període. Si l’esborres, les perdràs.

## Si s’ha interromput la primera configuració {#interrupted-setup}

Fins que comença l’activació, pots reprendre la configuració tornant a carregar la pestanya on la feies. Si no, la
pàgina ofereix **Torna a començar** i **Recupera una còpia de seguretat**. Totes dues opcions esborren de la mateixa
manera la configuració a mig fer. La segona obre després la restauració d’un servidor nou. No cal contrasenya.
Qualsevol persona que pugui obrir la pàgina de reparació pot triar una opció i veure’n el resultat. Quan en tries una,
el servidor comprova què esborraria i la pàgina t’ho mostra.

Si encara veus les pantalles de configuració, totes dues opcions et demanen primer que l’aturis. **Atura la
configuració** posa fi a la configuració de qui l’està fent. No es pot desfer. No esborra res i reinicia el servidor.
Després de **Torna a connectar**, **Torna a començar** i **Recupera una còpia de seguretat** mostren què esborrarien.
**Cancel·la** ho deixa tot com està.

Si tries **Torna a començar**, veuràs «L’opció Torna a començar esborra les dades que vas introduir abans que s’aturés
la configuració. No es va enviar cap factura a l’AEAT.» Marca «Esborra l’intent anterior i torna a començar.» i torna
a triar **Torna a començar** per esborrar-ho tot.

Si tries **Recupera una còpia de seguretat**, veuràs «L’opció Recupera una còpia de seguretat esborra primer les dades
que vas introduir abans que s’aturés la configuració. No es va enviar cap factura a l’AEAT. Després podràs triar la
còpia de seguretat.» Marca «Esborra l’intent anterior i recupera una còpia de seguretat.» i torna a triar **Recupera
una còpia de seguretat** per esborrar-ho tot.

Si falta la base de dades de la configuració, les dues opcions mostren fins on va arribar segons el registre de
configuració. No hi veuràs «No es va enviar cap factura a l’AEAT.» Per esborrar-ho tot, marca «No es va enviar res a
l’AEAT ni es va fer cap venda.» i torna a prémer el mateix botó.

Si no es pot llegir una part de la base de dades, veuràs «La configuració anterior no es va completar correctament.»
Tampoc hi veuràs «No es va enviar cap factura a l’AEAT.», perquè pot ser que el servidor no hagi pogut comprovar si hi
ha factures. Totes dues opcions esborren igualment la base de dades.

Si la configuració ja ha acabat o la base de dades conté una factura o un altre registre que Waitron no esborra mai,
la pàgina explica el motiu i no ofereix cap de les dues opcions. Tampoc no les ofereix si el servidor no pot confirmar
que sigui segur esborrar la configuració. Això inclou un registre de configuració il·legible, tret que aparegui la
confirmació següent. Cap opció funciona sense una connexió segura. Configura-la primer.

Si el registre està malmès, la pàgina pot oferir les dues opcions amb un avís després de comprovar que no hi ha vendes
ni registres fiscals a la base de dades. Waitron no pot saber si la configuració va arribar a l’AEAT. Amb qualsevol de
les dues opcions, si marques la confirmació i tornes a prémer el botó, esborres la base de dades de configuració,
incloses les dades de la carta i del personal. Tria **Cancel·la** per conservar-ho tot. Després de **Recupera una
còpia de seguretat**, tries la còpia que la substituirà.

Quan s’esborra la configuració, el servidor es reinicia. Després de **Recupera una còpia de seguretat**, **Torna a
connectar** obre «Uneix-te a un restaurant existent o recupera’l». Tria **Restaura des de la
meva ubicació de la còpia de seguretat** o **Restaura des d’una còpia de seguretat**, com en un servidor nou. Necessites la clau mestra de la
còpia i, si fas servir la teva ubicació, les dades d’emmagatzematge i les claus d’accés.

Després de **Torna a començar**, **Torna a connectar** obre «Configura aquest servidor», on tries com configurar-lo.
Si tornes a carregar la pàgina abans de prémer **Torna a connectar**, s’obre la primera pantalla sense recordar la
tria. Si et pregunta «És segura aquesta pàgina?», tria **Uneix-te o recupera** per restaurar.

Si després de qualsevol de les dues opcions veus «S’ha interromput l’esborrament», torna a carregar la pàgina per
continuar.

Si s’interromp **Torna a començar** i el servidor troba fitxers que aquesta operació no ha creat, com ara un local
copiat d’una còpia de seguretat, el servidor no arrenca. Si la pàgina mostra els fitxers, també et demana, per la
connexió segura del servidor, la contrasenya d’administrador que vas triar durant la configuració.

**Conservar-ho tot i aturar-se** deixa els fitxers com estan. La pàgina es manté fins que tornes a instal·lar Waitron.
**Apartar aquests fitxers i acabar «Torna a començar»** trasllada els fitxers sense canviar-los a una carpeta nova del
servidor i completa l’operació. El servidor inicia una primera configuració nova. La carpeta també conté una còpia del
fitxer de claus del servidor. Qui copiï la carpeta fora del servidor podrà llegir els secrets desats als fitxers.

Si s’afegeix, s’esborra o es modifica algun fitxer després d’obrir la pàgina, el servidor rebutja la tria i no canvia
res. Prem **Torna a provar l’arrencada normal** per tornar a veure els fitxers. A partir del sisè intent amb una
contrasenya incorrecta, hauràs d’esperar abans de tornar-ho a provar, com a màxim 15 minuts. Cada 15 minuts sense
errors es descompta un intent fallit. Si la pàgina diu que encara no s’han acabat d’apartar els fitxers, prem **Torna
a provar l’arrencada normal** per acabar de moure’ls. El servidor inicia una primera configuració nova.

Fes servir la connexió segura del servidor. Si el navegador no hi confia, tria primer **Configura la connexió segura**
a la pàgina de reparació. **Torna a comprovar** revisa la connexió sense fer cap reparació. **Atura** acaba aquest
intent. Pots tancar la pestanya o tornar a fer la comprovació.

Si la reparació continua fallant, atura’t aquí. La pàgina no pot reparar totes les configuracions de certificats ni
substituir un certificat instal·lat per separat. En aquest últim cas, comprova l’adreça HTTPS del servidor i atura’t
si hi veus un avís. Si el dispositiu bloqueja la instal·lació de certificats, fes servir un dispositiu del local que
la permeti. Abans de treure un certificat, compara’n el nom i l’empremta amb els que mostra aquest servidor.

Atura el servidor anterior i coordina’t amb els altres locals. Només una persona alhora ha de fer la recuperació per
al mateix contribuent.

## Tria la còpia {#source}

En un servidor nou no cal instal·lar el certificat. Accepta l’avís del navegador i tria **Uneix-te o
recupera** a la primera pantalla. A «Uneix-te a un restaurant existent o recupera’l», tria segons on tens la còpia.

Per a una còpia programada o la còpia contínua al teu emmagatzematge, tria **Restaura des de la meva ubicació de la còpia de seguretat**.
Omple **Nom del contenidor**, **Regió** i **Carpeta** i introdueix les dues claus d’accés del proveïdor. Si no fas
servir Amazon S3, indica també l’adreça d’emmagatzematge. Tria **Cerca còpies**.
Comprova la data i, si hi ha còpies de diversos servidors, el número del servidor. Tria la còpia i
escriu la **Clau mestra** o tria el paquet de recuperació. Mantén la pàgina oberta mentre el servidor
baixa el fitxer.

Per a un fitxer local, tria **Restaura des d’una còpia de seguretat**. Prem **Puja un fitxer** i tria el fitxer al
telèfon o a l’ordinador que fas servir. No tanquis la pàgina fins que el fitxer aparegui com a **Pujat**, el primer de la
llista de **Fitxer de còpia de seguretat**. També pots connectar al servidor una memòria USB o una unitat que
contingui el fitxer, prémer **Torna a cercar** i triar-lo a la mateixa llista. Un fitxer local de més de 4 GB necessita
una memòria USB o una unitat. Després, escriu la clau mestra del fitxer a **Clau mestra** o tria el paquet de
recuperació que la conté.

Si tens còpies a Waitron Cloud, també en pots descarregar una com a fitxer. Inicia sessió a Waitron Cloud
amb el compte propietari del local, obre el local i, a **Copias de seguridad** (en anglès, **Backups**), tria
**Descargar** (en anglès, **Download**) al costat de la còpia que vulguis, si pot ser una de marcada com a
**Verificada** (en anglès, **Verified**). Si Cloud t’ho demana, verifica la identitat. No canviïs el nom del
fitxer: el servidor reconeix pel nom els fitxers d’una memòria USB. Al servidor nou, tria **Puja un fitxer** o
connecta la memòria, com s’explica més amunt. El fitxer s’obre amb la clau mestra d’aquella còpia.

Després de [connectar el servidor nou al local amb què vas practicar](going-live.md#connect-cloud), Cloud
conserva les còpies de pràctica 30 dies a **Copias de preparación** (en anglès, **Preparation backups**). La
configuració no les ofereix des de Cloud, i un servidor amb vendes reals no es pot restablir. Per obrir-ne
una, descarrega-la a temps i restaura el fitxer en un altre servidor buit.

Per a Waitron Cloud, tria **Restaura des d’una còpia de seguretat** i després **Restaura des de Waitron Cloud**. Tria
**Inicia la recuperació de Cloud**. Amb **Obre Waitron Cloud**, introdueix al compte de Waitron Cloud el codi que
mostra la pàgina i aprova la sol·licitud. Torna al servidor i tria **Comprova l’aprovació**.

El servidor selecciona la còpia indicada a l’aprovació o, si no se n’ha indicat cap, l’última còpia verificada.
Si hi ha més de cinc còpies, tria **Mostra’n més** per veure còpies anteriors. Comprova’n la data i l’hora. Escriu la **Clau mestra** d’aquesta còpia o tria el paquet de recuperació. També pots
canviar de còpia després de triar **Revisa la còpia**. Si la pàgina mostra «Vols restaurar aquesta còpia de seguretat?»,
tria primer **Enrere**. Selecciona l’altra còpia, escriu-ne la clau mestra i torna a triar **Revisa la còpia**. Si
encara no hi ha cap còpia verificada, torna a triar **Comprova l’aprovació** quan n’hi hagi una.

Amb **Afegeix un servidor de reserva**, aquest servidor s’uneix al principal i manté una còpia de les dades del restaurant.
Un cop incorporat, pot prendre el relleu. Consulta [Traspassa el local a un servidor de reserva](servers.md#hand-over)
i [Si falla el servidor principal, comença aquí](servers.md#emergency). Un servidor nou no es pot unir a un principal
que ja no hi és. En aquest cas, tria una opció de restauració.

Tria un servidor amb prou espai lliure al disc per a la base de dades recuperada i les còpies temporals necessàries
per obrir la còpia de seguretat.

Si restaures des d’una memòria USB o una unitat, mantén la pàgina oberta mentre el servidor copia el fitxer. Si es tanca abans
d’acabar, el servidor deixa de copiar i no restaura res. Torna a obrir la pàgina i repeteix la restauració.

Tria **Revisa la còpia**. Comprova el local, l’empresa, la data i l’hora de la còpia i el **Mode** abans de continuar.
El servidor restaurat funcionarà en el mode indicat, **Real** o **Preparació o demostració**. A **Més sobre aquesta
còpia** trobaràs la resta de dades. Mantén separades la producció i la preproducció. Si el manifest està malmès o
incomplet, tria una altra còpia completa. Si el format no és compatible, instal·la una versió de Waitron que l’admeti
abans de tornar-ho a provar.

A «Vols restaurar aquesta còpia de seguretat?», comprova de quan és la còpia. Si la data de la còpia de la
teva ubicació figura com a **Desconeguda**, el servidor no sap quan s’hi van escriure dades per última vegada.
Hi poden faltar vendes i canvis recents. La restauració substitueix la base de dades d’aquest servidor.
Perdràs les vendes i els canvis posteriors a la còpia.

Si Waitron Cloud ofereix una còpia contínua més recent, tria **Fes servir la còpia contínua** per revisar-la amb la mateixa aprovació. **Enrere** et torna a la llista.

Per a un fitxer, si la pàgina mostra **Còpia contínua**, la còpia de la teva ubicació es va actualitzar després de crear el fitxer que has triat. Tria **Fes servir la còpia contínua** per revisar-la, amb la ubicació i la clau mestra ja emplenades. **Enrere** et torna al fitxer. Si el servidor no pot
consultar aquesta ubicació, la pàgina no n’indica res.

A **Abans de restaurar**, marca cada casella només quan hagis comprovat que l’afirmació és certa.

- Cap altre servidor en funcionament té vendes més recents.
- El servidor anterior i els de reserva estan apagats.
- Ningú més està configurant ni restaurant un servidor d’aquesta empresa.

Tria **Restaura la còpia**. Si veus «Pot ser que el servidor anterior encara funcioni», comprova que està apagat
definitivament abans de marcar la casella addicional, si apareix. Si veus aquest avís en revisar una còpia contínua de Cloud, no hi ha cap casella per marcar. Mantén apagat el servidor anterior, espera 11 minuts des de la darrera pujada i torna a triar **Revisa la còpia**. Si restaures des de la teva ubicació de la còpia de seguretat,
pot ser que ja et demani aquesta confirmació en triar **Revisa la còpia**.

Si veus «Aquest servidor no pot restaurar aquesta còpia», **Tria una altra còpia** et torna a
«Uneix-te a un restaurant existent o recupera’l». Per a una còpia de Waitron Cloud, et torna a la llista de
còpies.

Conserva els paquets de recuperació anteriors. Potser et caldrà una de les claus mestres per obrir una còpia.

En un servidor restaurat des de Waitron Cloud, si **Serveis al núvol** indica que no es pot llegir la
sol·licitud de reconnexió desada, tria **Obtén una nova sol·licitud de reconnexió** i demana al propietari de Cloud
que l’aprovi a Cloud.

## Acredita l’accés a la còpia triada {#proof}

Al final de la preparació, el pas **Paquet de recuperació** mostra la clau mestra una sola vegada. Tria
**Descarrega**, **Imprimeix** o **Copia**. Guarda el paquet o la clau copiada fora del servidor i tria **Continua**.
Obre **Còpies de seguretat** des de l’avís del tauler per configurar les còpies.

El servidor fa servir la clau mestra que has introduït per revisar la còpia. Si restaures des d’un fitxer o
des de la teva ubicació de la còpia de seguretat, pot ser que a «Vols restaurar aquesta còpia de seguretat?»
et demani una altra clau mestra. Tria el PDF del paquet de recuperació corresponent, escaneja’n el codi QR
o escriu la clau. Si Waitron Cloud rebutja una clau, tornaràs al camp **Clau mestra** de la pàgina de Cloud.

Si **Còpies de seguretat** no pot confirmar la clau desada, conserva tant l’anterior com la que acabes de desar. Si
estàs canviant la clau, encara pots copiar o descarregar les dues claus que veus. Interromp el canvi i surt de la
pàgina sense tornar a enviar res. La pàgina no pot diagnosticar conflictes entre els ajustos de les claus ni confirmar
quina clau obre una còpia concreta. No substitueixis cap de les dues claus guardades basant-te en aquest avís.

Si les còpies programades estan desactivades perquè no es poden fer servir els ajustos desats, obre **Còpia programada** a **Còpies de
seguretat**. Torna a triar les destinacions i la programació, i indica quantes còpies vols conservar i quina antiguitat
màxima poden tenir: la pàgina deixa buits els dos límits perquè el servidor no pot llegir els que vas desar.
**Activa les còpies** substitueix els ajustos desats. Per conservar-los, surt sense aplicar els canvis.

Tria una carpeta fora de la carpeta temporal del servidor, que es buida en arrencar. Si el servidor rebutja una
carpeta, corregeix-la abans de tornar a aplicar els canvis. Els ajustos es poden desar encara que el
servidor no els pugui carregar: llegeix el missatge de sobre dels botons abans de confiar en la còpia nova.

Si **Còpies de seguretat** indica que no es poden fer servir els ajustos desats, obre **Còpia programada** i tria **Què ha registrat el
servidor**. El tauler mostra fins a cinc errors des de l’última arrencada, del més recent al més antic. Per a cadascun
indica quan ha passat i què ha fallat, per exemple, el número de la clau que protegia els ajustos i els números de les
claus que té el servidor.

Després veuràs quan es va escriure per última vegada el registre actual i, si es pot llegir, les carpetes i
l’emmagatzematge fora del servidor que indica i si existeix cada carpeta. També veuràs si el servidor té una clau de
xifratge de còpies que pugui fer servir. El tauler mostra l’identificador de la clau d’accés a l’emmagatzematge, mai
el secret. De la clau de xifratge només en mostra l’empremta.

**Torna a llegir** actualitza les dades sense canviar res ni activar les còpies. **Atura** tanca el tauler. El tauler
no repara res. Per substituir els ajustos desats, torna a triar les destinacions i aplica els canvis. Conserva les
claus de xifratge i els fitxers de les còpies.

Si la còpia contínua indica que no s’han pogut fer servir els ajustos amb seguretat, obre **Còpia contínua** a
**Còpies de seguretat** i tria **Canvia la ubicació**. Corregeix els camps marcats. **Prova** comprova l’accés, l’escriptura segura i el xifratge sense canviar els ajustos.
Llegeix un fitxer de prova amb la clau correcta i comprova que no es pugui llegir amb una clau incorrecta ni sense clau.
Si el proveïdor permet llegir el fitxer sense la clau correcta, tria un altre proveïdor.
**Prova** també indica si els ajustos del proveïdor bloquegen les claus de xifratge proporcionades pel client.
**Desa i activa** pot habilitar aquestes claus i repeteix les comprovacions. El canvi en els ajustos del proveïdor es manté encara que falli una comprovació posterior. **Cancel·la** conserva els ajustos desats. El formulari no pot
diagnosticar un error de configuració del servidor mateix. Si el problema continua, conserva les claus de xifratge i
les còpies que ja tens.

Si la còpia contínua s’atura o es rebutja, consulta el motiu i les opcions disponibles a [Còpies de
seguretat](backups.md#bucket-copy).

Si la campana o **Estat del servidor** avisa que no s’estan eliminant les còpies antigues de la ubicació de la còpia
de seguretat o del servidor de reserva, les còpies es conserven. Mentre la còpia funciona amb normalitat, Waitron ho
torna a provar cada dia i retira l’avís quan troba el marcador.

Per demanar abans un marcador nou, un encarregat o administrador pot triar **Reinicia el servidor** a **Estat del
servidor** fora de les hores de servei. Això inicia una còpia completa amb un marcador nou. Les caixes deixen de
vendre durant el reinici.

Si un altre servidor ha substituït aquest, apaga aquest servidor perquè només un atengui el local.

## Després de triar Restaura la còpia {#series}

Si aquest navegador ha desat dades de factures del contribuent i l’entorn seleccionats, veuràs **Factures vistes en
aquest dispositiu** a **Més sobre aquesta còpia**. Cada
entrada mostra un número de factura desat, la data d’emissió i l’empremta. Compara’ls amb el
teu historial. La llista pot ser incompleta i es perd si esborres les dades del navegador.

Pots fer la recuperació amb un dispositiu nou o sense accés a l’emmagatzematge del navegador. Les dades es queden en
aquest navegador i no s’envien amb la sol·licitud de recuperació. L’informe només llegeix les dades disponibles en
aquesta adreça de Waitron. No en busca en altres dispositius.

Mantén oberta la pàgina «S’està preparant la restauració». El servidor comprova l’hora.
La restauració comença automàticament
quan s’acaba el compte enrere. **Cancel·la** et torna a «Vols restaurar aquesta còpia de seguretat?» i conserva
les caselles marcades. Si tornes a triar **Restaura la còpia**, el compte enrere torna a començar.

Si el servidor no pot comprovar l’hora per internet, s’obre **Comprova l’hora**.
Compara els dos rellotges. Tria **Sí** només si tots dos marquen l’hora correcta.
Si coincideixen però l’hora és incorrecta, tria **No**.

Si no coincideixen, tria **Aquest dispositiu** per ajustar el rellotge del servidor a l’hora
d’aquest dispositiu. La pàgina continua sola. Si tries **El servidor**, **Cap de les dues hores
és correcta** o **No**, corregeix l’hora del dispositiu, torna’t a connectar al servidor i
tria **Torna a comprovar l’hora**.

El servidor comprova l’historial i l’hora encara que la clau obri la còpia. Si la comprovació
de l’hora impedeix la restauració, resol el problema i tria **Torna-ho a comprovar** al costat de **Cancel·la**.

Si després de prémer el botó de restauració cal tornar a confirmar l’hora, la mateixa pàgina mostra l’hora del
servidor i la del dispositiu. Si totes dues són correctes, tria **Confirma l’hora**. Si la del servidor és incorrecta
i la del dispositiu és correcta, tria **Aquest dispositiu**.

Si has tancat la pàgina, obre qualsevol pàgina del servidor en un telèfon, ordinador o caixa de la xarxa del local. A
**Comprova l’hora** veuràs els dos rellotges. Tria **Sí** si coincideixen i són correctes o **Aquest dispositiu** si
només és correcta l’hora del dispositiu. Quan s’obri **Clau mestra**, escriu la clau de la còpia triada i tria
**Continua**. La restauració continua sola.

Si el servidor indica que no ha pogut acabar d’arrencar, tria **Torna a provar l’arrencada normal**
o, si la pàgina ho ofereix, **Descarta aquesta restauració** i torna a restaurar.
Després de tres intents d’arrencada fallits, el servidor ho torna a provar automàticament si passen cinc minuts sense que ningú obri la pàgina de recuperació ni hi enviï cap formulari.

Si la pàgina no troba el servidor després de restaurar, mostra **Tauler** i **Punt de venda**. Obre’n un. Pot ser que
el navegador et torni a avisar sobre el certificat del servidor, perquè la restauració el canvia: accepta l’avís. Si la
pàgina continua sense carregar-se, torna-ho a provar d’aquí a uns minuts.

Si la còpia no té cap administrador actiu amb contrasenya, tria una altra còpia.

## Si s’interromp la recuperació {#resume}

Si la còpia descarregada no ha passat les comprovacions, torna-ho a provar o tria una altra còpia.

Si encara hi ha una restauració anterior desada, s’executarà quan arrenqui el servidor. Tria una altra restauració per
substituir-la.

Fins que prems el botó de restauració, la pàgina només conserva el que has introduït mentre està oberta. Si canvies el
fitxer, les dades de la ubicació o la clau, es descarta el resultat de les comprovacions. Si tornes a carregar la
pàgina, veuràs la primera pantalla.

Tria **Uneix-te o recupera** o, a «Configura aquest servidor», **Uneix-te a un restaurant o recupera’l** (**Recupera
un restaurant** si la pàgina ha trobat un altre servidor de Waitron) i torna a començar la restauració. Si el servidor
la rebutja, tornaràs al formulari o a «Vols restaurar aquesta còpia de seguretat?». La pàgina conserva la clau que has
fet servir per obrir un fitxer o una còpia contínua. Torna a escriure-la quan el formulari de recuperació te la
demani.

Quan comença la restauració, veuràs «S’està configurant aquest servidor» i la pàgina et demanarà que la mantinguis
oberta. El servidor desa la sol·licitud i es reinicia. Si s’atura després de desar-la, l’executa a l’arrencada
següent. Si s’atura mentre escriu les dades de la còpia, ho torna a provar a cada arrencada posterior.

Mantén oberta la configuració fins que t’indiqui que el servidor està a punt o et demani que facis algun
pas, o fins que s’obri **Tauler** o **Punt de venda**.

## Després de la recuperació {#after-recovery}

Deixa el servidor anterior apagat i desconnectat de la xarxa. Si torna a arrencar abans de poder verificar la
substitució, encara pot vendre i emetre factures.

Les vendes posteriors a la còpia no són al servidor. Si no van arribar a l’AEAT, tampoc no poden aparèixer a
**Enviament fiscal**. Conserva els tiquets en paper i els diners del calaix.

Obre **Vendes i impostos → Enviament fiscal** i consulta [Possibles buits a
l’historial](fiscal-filing.md#missing-history). A **Canvis d’identitat sense traspàs** veuràs la restauració amb
l’última factura que conté la còpia, si n’hi ha cap. El servidor anterior pot haver emès factures posteriors que no
són a la còpia.

A la caixa, abans de cobrar un compte que estava obert a la còpia, el personal ha de respondre [**La taula ja ha
pagat?**](table-service.md#copied-bill). Consulta els [comptes anteriors al canvi o la restauració](servers.md#reconciliation), a **Intervals del traspàs**.

Quan tingui connexió, el servidor comprovarà els registres de l’AEAT. Les factures que té
l’AEAT i que aquest servidor no ha emès apareixeran a **Factures que té l’AEAT i que aquest servidor no ha emès**.
Tria **Exporta aquests casos per a l’assessor fiscal** i dona-li el fitxer. No tornis a introduir aquestes vendes.
L’AEAT ja les té.

Si el local fa servir Waitron Cloud, torna a connectar el servidor recuperat a **Sistema → Serveis al núvol**.

- Si apareix **Sol·licita la reconnexió**, tria aquesta opció i després **Obre Cloud**.
  Demana al propietari de Cloud que hi aprovi la sol·licitud amb el codi que mostra el servidor. De
  tornada al servidor, tria **Comprova la reconnexió**.
- Si la sol·licitud ha caducat o no veus aquest botó, tria **Connecta’t a Cloud** o **Inicia sessió a Waitron Cloud**,
  l’opció que aparegui.
- Si el servidor mostra un codi, tria **Obre Cloud** i demana al propietari de Cloud que hi
  aprovi la sol·licitud. De tornada al servidor, tria **Comprova la connexió** i després **Connecta
  aquest local**.
- Si l’accés remot està desactivat, tria **Activa** al costat d’**Accés remot**.

## Conflicte de facturació en un servidor en funcionament {#invoice-conflict}

Si el servidor conserva les comandes i els pagaments però deixa d’emetre factures per un conflicte d’identitat, fes
servir [Recupera una identitat de facturació](box-status.md#invoice-conflict) amb la clau mestra actual del local.
Aquest procediment canvia la identitat en ús sense restaurar cap còpia. Conserva el registre rebutjat i el cas obert.
Abans de continuar, desconnecta de la xarxa qualsevol servidor antic o copiat.
