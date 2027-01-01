# Estat del servidor

A **Estat del servidor** pots veure d’una ullada com van les vendes, els enviaments a Hisenda,
les còpies de seguretat, les impressores, els lectors de targetes, el rellotge i l’espai al disc.
Ací pots alliberar espai si el disc s’omple. Quan un avís ho demana, un responsable o un
administrador pot reiniciar Waitron des d’ací. Per a llegir el registre, obri **Diagnòstics**.

Obri **Vendre** per a comprovar les vendes, els enviaments a Hisenda, les impressores i els lectors de targetes. A **Servidor** tens les còpies, el rellotge, el disc, la xarxa i els botons per a reiniciar i apagar. A **Actualitzacions** pots consultar la **Versió de Waitron**, configurar les actualitzacions automàtiques i, mentres hi ha una actualització, veure **Sistema del servidor**. El punt de cada pestanya indica el problema més urgent.

## Com obrir la pàgina {#open}

En la pantalla del servidor, el tauler mostra **Obri-ho en el telèfon** quan guardes o tries un fitxer o imprimixes des del navegador. Connecta el telèfon a la mateixa xarxa, escaneja el codi, inicia la sessió i repetix l’acció en el telèfon. Per a obrir un enllaç extern, només cal escanejar el codi. Si tries **Passa a En servei**, la finestra es diu **Passa a En servei des del mòbil o l’ordinador**: escaneja el codi i inicia la sessió, i la pàgina s’hi obri. Les impressores de Waitron imprimixen com sempre.

En la pantalla del servidor només pots previsualitzar i guardar un informe de problema nou si has iniciat la sessió, tens connexió i pots guardar informes. No el pots baixar des d’allí.

Obri **Sistema → Estat del servidor**, just a sobre de **Diagnòstics**. Només veuràs la pàgina
si tens **Gestiona les còpies de seguretat, les actualitzacions i els certificats**. S’actualitza aproximadament cada 15 segons. La pots deixar oberta,
però les actualitzacions automàtiques no compten com a activitat i la sessió pot caducar.

En un servidor substituït només veus Rellotge, Espai al disc i Xarxa, sense pestanyes. Pots reiniciar un servidor substituït. No ofereix **Allibera** ni permet canviar la xarxa wifi.

Si tens un problema al tauler i en vols conservar un fitxer, tria la bafarada amb el signe
d’exclamació de la barra superior (**Informa d’un problema**). Si no veus el botó, obri el tauler per HTTPS.

Amb la sessió iniciada i connexió, obri **Detalls tècnics** per a revisar el fitxer. Prem **Informa d’un problema** per a guardar-lo en el servidor per als responsables i administradors. Abans d’iniciar la sessió, sense connexió o amb accés només per a inspeccionar factures, el pots descarregar en un altre dispositiu. L’enviament a Cloud és un pas a banda després de guardar-lo.

Si en **Detalls tècnics** hi ha **Annex per a Waitron Cloud**, revisa’l abans de guardar. Després de guardar, prem **Envia a Waitron Cloud** per a enviar-lo. Inclou els codis d’error, la versió de Waitron i dades bàsiques de la instal·lació. El servidor t’indica si Cloud l’ha rebut o si ho tornarà a provar. Si l’envies amb una descripció, la descripció queda en el servidor perquè la revise un administrador. Si ets administrador, envies directament la teua descripció.

Durant la configuració, tria **Informa d’un problema** a la capçalera. Pots conservar l’informe
encara que el servidor no responga o la pàgina oberta perda la connexió.

En un altre dispositiu, descriu què ha passat, revisa la previsualització i tria **Descarrega
l’informe**. El fitxer conté la descripció i l’activitat recent del navegador. Evita incloure-hi
contrasenyes, dades de pagament o informació personal.

Si Waitron no s’inicia, o es para tot sol, el servidor mostra una pàgina que ho indica. En eixa pàgina, tria **Detalls tècnics** al final de la pàgina per a llegir l’error i el registre. En un altre dispositiu també pots triar **Descarrega els detalls**. El fitxer, en anglés, conté el codi d’error, la versió de Waitron i les últimes línies del registre del servidor, o indica per què s’ha omés el registre.

Si el disc és ple, consulta **Què ocupa l’espai** al final de la pàgina. El que ocupa més espai apareix primer.

## Com llegir el registre del servidor {#diagnostics}

Obri **Sistema → Diagnòstics**. D’entrada veuràs els avisos i els errors en el fus horari
del local. La data davant de l’hora et permet distingir els dies anteriors. Busca per
esdeveniment, detall o identificador de sol·licitud. Pots ometre els accents o escriure només
una part de l’identificador.

En **Informes de problemes**, prem **Actualitza els informes** per a vore els informes nous de les caixes i del tauler. Obri un informe per a llegir la descripció, desplegar **Detalls tècnics** o prémer **Descarrega l’informe**. Quan confirmes **Elimina…**, s’esborra l’informe del servidor. El servidor afig un informe propi quan no pot llegir del tot una resposta de l’AEAT.

Per a reproduir un problema, tria **Activa el registre detallat**. Just després de reproduir-lo,
tria **Tots els nivells (últims 5 minuts)**.

Si ets administrador, llig les descripcions del personal a **Descripcions de problemes
pendents de revisió**. Tria **Envia la descripció** per a compartir-la amb Waitron Cloud o
**Descarta la descripció** per a eliminar-la del servidor. Amb **Actualitza les descripcions**
pots veure si n’hi ha de noves.

## Què indica cada fila {#rows}

Les files sense punt no indiquen cap problema.

- **Verd** indica que tot va bé.
- **Ambre** indica que cal parar-hi atenció o que falta configurar alguna cosa.
- **Roig** indica que hi ha alguna cosa que no es pot guardar o cobrar. Pot ser que el disc
  siga ple, que la data no permeta registrar vendes o que els cobraments esperen la confirmació
  de l’hora. En tots tres casos, **Vendes** també es posa en roig.

Cada fila mostra els avisos corresponents. A **Còpies de seguretat**, **Servidor de reserva**,
**Impressores** i **Lectors de targetes**, si tens accés a la pàgina i la fila és ambre, roja o està marcada com a **No necessari**, hi trobaràs un botó per
obrir-la, com ara **Ves a Còpies de seguretat**. Els avisos amb pàgina pròpia també tenen un
botó per a obrir-la. Damunt de les pestanyes, al costat de **Mostra tots els avisos**, veuràs quants
avisos queden fora de les files.

A **Hisenda**, tria **cas** quan aparega en una incidència o al resum d’un sol cas obert.
El cas s’obri sobre [Enviament fiscal](fiscal-filing.md#cases). Per a obrir-lo en una pestanya
nova, fes clic amb Ctrl o Cmd o utilitza el menú de l’enllaç del navegador. Quan el motiu o el
resum afecta diversos registres, **Ves a Enviament fiscal** obri la llista.

Quan tot va bé, veuràs estes dades.

- **Vendes** indica **Es registren amb normalitat** i l’hora de l’**Última venda**.
- **Hisenda** indica **S’envien amb normalitat** i l’última vegada que Hisenda va acceptar
  registres. És l’hora del servidor en començar aquell enviament. Si el servidor no envia
  registres a Hisenda, ho veuràs ací.
  Abans de la primera venda real, pots veure **Encara no hi ha res per a enviar**.
  A Demostració i Preparació veuràs **Les vendes de pràctica no s’envien**.
- **Còpies de seguretat** mostra l’hora de la còpia més recent entre les programades i la còpia en directe.
  Si una còpia va endarrerida, veuràs l’avís encara que una altra estiga al dia.
  Obre [Còpies de seguretat](backups.md) per a veure els detalls.
- **Servidor de reserva** mostra la còpia al servidor de reserva quan n’hi ha un d’aparellat.
  En este cas, **Còpies de seguretat** només mostra les còpies programades.
  Veuràs el retard en segons i quan ha aplicat l’última actualització.
  Si hi diu **S’estan rebent els últims canvis** o **S’està reconstruint la còpia**, deixa els dos servidors
  encesos. Si hi diu **El servidor no pot saber quan es va fer la còpia**, comprova la parella a **Servidors**.
  Abans del traspàs es posa al dia la còpia del servidor de reserva. La campana avisa si hi ha més d’un minut de canvis pendents o si fa dos minuts que el
  principal no hi pot contactar.
- **Impressores** indica **No s’ha detectat cap problema** i els noms de les impressores
  configurades.
  Ací i a la campana veuràs el nom de l’estació si un plat de les últimes 24 hores no té el tiquet imprés i l’estació no té cap impressora ni pantalla d’estació en ús.
- **Lectors de targetes** indica **No s’ha detectat cap problema** i els noms dels lectors
  configurats.
  Si el proveïdor indica que un lector no té connexió, ací en veuràs el nom. Amb la campana o
  la pàgina oberta, el servidor consulta el proveïdor com a màxim una vegada cada cinc minuts.
  L’avís pot arribar amb uns minuts de retard. Si els pagaments amb targeta estan desactivats,
  la fila no apareix.
  Si només uses datàfons independents, en veuràs els noms sense punt.
- **Rellotge** indica si el servidor està sincronitzat amb l’hora d’internet. Si el servidor de reserva marca una altra hora, o si un dispositiu discrepa quan el servidor
  no està sincronitzat per internet, compara els dos rellotges abans de decidir quin cal corregir.
- **Espai al disc** mostra l’espai lliure i el total, i quant ocupen les teues dades, les còpies
  locals, els registres d’activitat i tota la resta. **Tota la resta** inclou uns 8 MB de reserva
  per a poder arrencar amb el disc ple i eliminar fitxers innecessaris. Si els ha usat per
  arrencar, les caixes queden parades fins que hi ha uns 24 MB lliures i el servidor torna a
  reservar els 8 MB.
  Si veus **Disc sense bloquejar**, qui robe el disc podrà llegir tot el que hi ha.

Si no uses impressores o lectors de targetes, tria **Marca com a no necessari** a la fila buida per llevar-ne el punt ambre. Per tornar-lo a mostrar, tria **Marca com a necessari**.

Consulta **Versió de Waitron** per a saber quan ha acabat l’intent i si el servidor ha
instal·lat la versió oferta o ha tornat a l’anterior.
Si reps un correu que t’avisa que s’ha
tornat a la versió anterior, obri **Sistema → Estat del servidor → Actualitzacions** i comprova esta fila.

Si una actualització espera una còpia, comprova la versió i l’hora de l’última còpia
confirmada fora d’este servidor. Si només veus la versió, no se sap l’hora de la còpia.
Tria **Ves a Còpies de seguretat** per a revisar l’emmagatzematge.
Una còpia nova per si sola no lleva l’avís. Fa referència a l’últim intent d’actualització.

Si l’actualització no pot esperar, tria **Actualitza sense una còpia nova**. Comprova la
versió i l’horari abans de prémer **Permet l’actualització**. Si el servidor s’espatlla
durant la instal·lació, pots perdre les vendes posteriors a l’última còpia fora del servidor.
El permís només val per a esta versió.
El servidor intenta abans fer una còpia. Si desactives la instal·lació automàtica o esborres
l’horari, també es retira el permís.
Per a retirar-lo abans que comence la instal·lació,
tria **Espera una còpia**.

Si falla un enviament, **Hisenda** indica quants registres esperen i si el servidor ho torna
a provar a soles o n’hi ha algun de parat. **Pendents d’enviar des de** indica quan es va
crear el més antic.

Si no s’han pogut carregar els avisos, les files continuen visibles i poden semblar correctes
encara que hi haja problemes. Tria **Torna-ho a provar**. Si alguna comprovació ha fallat,
la pàgina t’avisa que hi pot faltar algun problema.

## Horari nocturn de les actualitzacions {#automatic-upgrades}

A **Sistema → Estat del servidor → Actualitzacions**, **Actualitzacions automàtiques** indica si estan activades i en quin horari. Tria **Canvia**. Introduïx l’hora
d’inici i la de finalització en l’hora local del restaurant. Deixa almenys 60 minuts entre
les dos hores. Pots acabar després de mitjanit.

**Permet la instal·lació automàtica** està activat per defecte. Mentres ho estiga, el servidor
instal·la les versions noves a soles durant este horari, però només si ningú no ha venut ni pagat
en els últims deu minuts i no hi ha cap compte obert. Si hi ha còpies de seguretat
configurades fora del servidor, primer comprova que n’hi haja una al dia. Si no ho pot confirmar,
normalment manté la versió i ho torna a intentar la nit següent. Si Waitron no arranca
i el servidor mostra la pàgina de recuperació, continua esperant este horari,
però normalment no espera que es tanquen els comptes ni que hi haja una còpia de seguretat al dia.

Si hi ha un servidor de reserva, este instal·la primer la versió nova. El principal continua venent i
la instal·la a la nit, quan el de reserva ja la té. Si un dels dos servidors mostra la
pàgina de recuperació, la versió reparada no s’instal·la sola. Si el servidor de reserva falla en els pocs
minuts en què el principal canvia de versió, pot ser que al matí el principal encara l’espere i no
venga. Al cap de deu minuts, el servidor principal envia un correu als responsables i administradors, si el restaurant té el seu propi servidor de correu.
Si és un restaurant real connectat a Waitron Cloud, Cloud també envia un correu al propietari del
compte de Cloud quan han passat almenys dues hores des de l’últim contacte amb el servidor.
El servidor principal torna a vendre a soles quan el de reserva respon que no ha pres el relleu. Si el de reserva està apagat, la
pàgina del principal permet a un administrador triar
[**Pren el relleu com a servidor principal**](servers.md#carry-on).

La campana avisa els responsables i administradors quan una actualització no s’ha
completat i el servidor ha tornat a la versió anterior, quan el servidor de reserva no s’ha pogut actualitzar, quan una actualització automàtica ha
instal·lat una versió nova que al principi no va arrencar bé, quan no s’ha instal·lat una versió nova
perquè no s’ha pogut confirmar que hi haja una còpia de seguretat al dia fora del servidor,
o quan fa més de 14 dies que una
versió nova està en espera.

Per a suspendre la instal·lació sense perdre l’horari, desactiva **Permet la instal·lació
automàtica**
i tria **Guarda**. Per a ometre la instal·lació de les actualitzacions ofertes, deixa les dos hores
en blanc i guarda els canvis. **Cancel·la** conserva la configuració anterior.

## Com actualitzar el sistema del servidor {#box-system}

El sistema en què funciona Waitron necessita correccions de seguretat de tant en tant. Obri **Sistema → Estat del servidor → Actualitzacions**. La fila **Sistema del servidor** només apareix mentres hi ha una actualització, o el resultat d’una, per a mostrar.

Tria **Prepara l’actualització**. El servidor descarrega les correccions i les instal·la en una segona còpia del seu sistema, mentres les caixes continuen venent. Quan la fila indique **L’actualització està a punt**, tria **Actualitza i reinicia**. La pàgina et demana confirmació: tria **Actualitza i reinicia** per a continuar o **Para** per a deixar-ho com està.

Cap caixa pot vendre fins que el servidor torne a estar en marxa. Després, el servidor comprova l’actualització, durant deu minuts com a màxim. Mentrestant, les caixes poden vendre, i **Reinicia el servidor** i **Apaga este servidor** ixen en gris fins que acaba. Si l’actualització no funciona, el servidor torna al sistema que tenia abans, de manera que es pot reiniciar dos vegades. Si el servidor es bloqueja, apaga’l i torna’l a engegar: arrancarà amb el sistema que tenia abans. La fila indica si l’actualització ha funcionat.

Si la fila indica que el disc es va obrir amb la clau mestra, apaga el servidor i torna’l a engegar. Quan arranque sense demanar la clau mestra, torna a triar **Prepara l’actualització**.

Els responsables i els administradors poden preparar i instal·lar l’actualització, i la campana els avisa quan n’hi ha una.

Si hi ha un servidor de reserva, este actualitza el seu propi sistema a soles entre les 03:00 i les 05:00, hora local, encara que les actualitzacions automàtiques estiguen desactivades. Només ho fa mentres els dos servidors estan encesos. Només es reinicia el de reserva. Les impressores que hi estan connectades esperen fins que torna a estar en marxa. Si el seu sistema nou no arrenca bé, el de reserva torna al que tenia abans i només ho torna a intentar quan s’hi ha instal·lat una versió nova de Waitron. La campana avisa quan al sistema del servidor de reserva li falten correccions de seguretat.

## Comprova la xarxa {#network}

Quan el servidor pot informar de la connexió, **Xarxa** mostra la connexió per cable i la seua
adreça, el nom de la Wi-Fi actual i el de la Wi-Fi guardada. Tria **Connecta a una Wi-Fi**,
selecciona la xarxa, introduïx la contrasenya i prem **Connecta**. Les xarxes amb un tipus
de seguretat no admès apareixen a la llista, però no les pots seleccionar.

En canviar de Wi-Fi pots perdre la connexió amb la pàgina. Si no tens connexió per cable,
tingues a mà un cable de xarxa o la pantalla del servidor per a tornar-t’hi a connectar.
Introduïx contrasenyes només a l’adreça HTTPS del tauler del mateix servidor.

Per a eliminar la xarxa, tria **Oblida la Wi-Fi guardada** i comprova el nom a la finestra de
confirmació. **Para** conserva la xarxa. **Oblida la Wi-Fi guardada** demana al servidor que
l’elimine. Per a tornar-la a utilitzar, busca-la i torna a introduir la contrasenya.

Si el servidor accepta la sol·licitud, vol dir que li ha arribat. **Últim canvi** indica què
ha passat amb la connexió activa. La còpia per a l’arrencada es mostra a part. Si està pendent
o ha fallat, pot ser que no tingues Wi-Fi a la pròxima arrencada.

La informació s’actualitza aproximadament cada minut i el resultat pot trigar un parell de
minuts a aparèixer. Si no saps com ha acabat la sol·licitud, consulta **Últim canvi** abans
de repetir-la. Si no s’ha pogut carregar la xarxa, tria **Torna-ho a provar**. Si falta la
targeta, torna a obrir **Estat del servidor** per a consultar-ho de nou.

## Torna a enviar els registres pendents {#retry-now}

Després d’un enviament fallit, el servidor fa una pausa. Si queden registres pendents i el servidor té el certificat, prem **Torna-ho a provar ara** a la fila **Hisenda** per saltar-te la pausa.

La fila indica quants registres es tornaran a intentar enviar. Hisenda demana un interval entre
enviaments. Els registres esperen fins al pròxim enviament permès, llevat que hi haja un lot
complet de 1.000 registres, que es pot enviar de seguida. Si el servidor encara no pot contactar
amb Hisenda, tornen a quedar pendents.

Sense el certificat, la fila explica per què el servidor no pot enviar els registres. Instal·la el certificat a **Ajustos del local → Negoci**. El servidor ho torna a provar en un màxim de cinc minuts.

## Conflicte d’identitat de facturació {#invoice-conflict}

Si el servidor deixa d’emetre factures perquè la seua identitat entra en conflicte amb una
resposta d’enviament o una consulta a l’AEAT, mantín desconnectat qualsevol servidor antic
o copiat. Canviar la identitat no impedix que un altre servidor continue venent.

Obri `/recovery/fiscal-conflict` en este servidor per HTTPS. Necessites la clau mestra actual
del local encara que hages iniciat la sessió al tauler. Escriu-la a **Clau mestra**, prem
**Tria el PDF del paquet de recuperació** i selecciona el paquet que la conté, o llig el
codi QR de la clau amb **Escaneja el paquet de recuperació**.

Prem **Comprova el conflicte** per a veure la factura i la identitat afectades. Confirma que
has desconnectat el servidor antic o la còpia i que ningú més recupera la identitat.
Tria **Compara els rellotges**. Si el servidor no pot comprovar l’hora per internet, veuràs
l’hora del servidor i la del dispositiu. Comprova que les dos siguen correctes i prem
**Confirma l’hora**.

Si no hi ha cap minut disponible, espera que acabe el compte enrere. La pàgina ho comprova
cada cinc segons. Quan acabe, torna a comparar els rellotges. Si el servidor encara no pot
comprovar l’hora per internet, torna a prémer **Confirma l’hora** quan t’ho demane.

Revisa la identitat seleccionada i prem **Canvia la identitat**. El compte enrere no fa mai
el canvi per tu. Es conserven les comandes, els pagaments i l’historial. Els resultats dels
enviaments i els casos existents no canvien. Una factura trobada a la consulta pot faltar
a l’historial del servidor.

Si es perd la resposta, la pàgina comprova el resultat del mateix intent. Si no hi ha
confirmació, no dones per fet que la identitat ha canviat. Prem **Comprova el conflicte** amb
la clau actual. Només quan la pàgina t’ho oferisca, tria **Comença un altre intent**, torna
a introduir la clau i compara els rellotges de nou.

**Para** esborra la clau introduïda i les confirmacions i para les comprovacions de la
pàgina. No desfà un canvi ja aplicat al servidor. Si has parat el procés durant l’enviament,
torna a obrir la pàgina i comprova el resultat.

## Com alliberar espai al servidor {#free-space}

A **Espai al disc**, el botó **Allibera** indica quant espai pots recuperar abans de prémer-lo,
per exemple **Allibera 120 MB**. Si quasi no queda res per a alliberar, el botó desapareix. Si el disc està ple o quasi ple i les còpies ocupen espai, pots obrir **Còpies de seguretat** des d’esta fila.

**Allibera** només elimina fitxers que el servidor ja no necessita.

- Informes d’error de fa més d’una setmana.
- Fitxers del registre d’activitat anteriors als dos més recents.
- Restes de còpies de seguretat interrompudes.

Conserva les vendes, la configuració i les còpies de seguretat. Quan acaba, veuràs quant espai
ha alliberat. Mentres hi ha una còpia en curs, **Allibera** deixa intacta la carpeta de treball,
incloses les restes de còpies interrompudes. La pàgina indica que no compta estos fitxers.

A **Espai al disc** pots veure què omple el disc. A **Còpies de seguretat**, obri la pàgina **Còpia programada** per a triar quantes
còpies vols conservar. Per a deixar-ho com estava, ix sense canviar res. Conserva la base de
dades, la clau de xifratge i les còpies guardades.

Abans de fer una còpia, si falta espai, el servidor pot eliminar les còpies més antigues del
disc. Conserva sempre l’última de cada carpeta, les anteriors a l’última restauració o configuració
des de zero i les de fora del servidor. Si encara falta espai, no fa la còpia i la campana
indica quant espai necessita.

Amb les còpies activades, quan queden menys d’uns 2 GB lliures, el servidor també elimina les
còpies més antigues amb els mateixos límits fins que queden uns 2,5 GB lliures. Si arrenca amb
el disc ple, pot fer el mateix per a poder arrencar. Quan ja funciona, t’avisa amb la campana i
per [correu electrònic](box-status.md#emails), com en els altres casos.

La data de cada còpia depèn del rellotge del servidor. Quan el servidor
[ajusta el seu rellotge](box-status.md#clock-own-device), durant tants dies com es conserven
les còpies, protegix també les més recents d’abans del canvi. En conserva tantes com de les
altres, a més de les habituals. Quan cal fer espai, elimina les anteriors al canvi en últim lloc.
Això només s’aplica als canvis que fa el servidor mateix, no als que fa el servici d’hora.

Des d’esta pàgina no pots eliminar altres fitxers ni traslladar les dades a un disc més gran.

Si la campana indica que no s’ha guardat l’última còpia per falta d’espai al disc, obri **Estat del servidor → Servidor** i comprova **Espai
al disc**. Prem **Allibera** si està disponible o ix sense prémer-lo per a deixar els fitxers
com estan. Alliberar espai no inicia cap còpia. Si no n’hi ha prou, conserva la base de dades,
la clau de xifratge i les còpies guardades.

## Quan el servidor es queda sense espai {#out-of-space}

Quan el disc està ple, les caixes avisen que Waitron no pot funcionar. A **Estat del servidor**,
les files **Vendre → Vendes** i **Servidor → Espai al disc** es posen en roig.

A la finestra roja del tauler, tria **Obri Estat del servidor**. Si veus **Inicia la sessió
com a responsable**, prem el botó per a identificar-te. Durant la parada també pots obrir
**Comprova els pagaments amb targeta** des del menú després d’obrir **Estat del servidor**.

Prem **Allibera**. Quan hi torna a haver prou espai, les caixes poden tornar a guardar les dades
sense reiniciar res. La pàgina i la campana del mateix tauler tornen a consultar el servidor
de seguida. En un altre ordinador, la campana oberta s’actualitza en un minut aproximadament.

Si encara falta espai, seguix la indicació que hi ha a la pestanya **Servidor**.

Si reps un avís d’espai en configurar la connexió segura, allibera espai primer. Torna a
comprovar l’espai amb el botó de la pàgina i seguix les instruccions de connexió.
Si tornes a instal·lar el servidor, comences de zero i perds el contingut llevat que restaures
una còpia de seguretat.

## Com reiniciar el servidor {#restart}

Obri la pestanya **Servidor**. **Reinicia el servidor** torna a engegar Waitron sense apagar el servidor. Totes les caixes
deixen de vendre fins que Waitron torna a funcionar. Per això, la pàgina et demana confirmació.
Tria **Reinicia** per a continuar o **Para** per a deixar-ho com està. Fes-ho quan t’ho indique
un avís. La pàgina s’actualitza a soles quan torna el servidor.

Els responsables i els administradors poden reiniciar el servidor.

Si arriba una comanda o un pagament mentres Waitron es tanca durant una actualització
nocturna, deixa temps perquè es torne a obrir amb la versió anterior.

## Ajusta el rellotge des del teu dispositiu {#clock-own-device}

Amb el permís **Gestiona els servidors**, que els administradors tenen per defecte, pots ajustar
el rellotge des del teu dispositiu o autoritzar l’ajust en una caixa. Mentres l’arrencada espera
la confirmació de l’hora, el personal també la pot confirmar des d’una caixa.

Si el rellotge marca una data anterior al 28 d’octubre de 2024, les caixes mostren
**No es poden registrar vendes perquè l’hora del servidor és incorrecta**. La campana també ho
indica
amb la data que marca el servidor. En este cas cal corregir l’hora abans de poder confirmar-la.

Si funciona el [servici d’hora](box-status.md#clock-service), ajusta el rellotge quan contacta
amb un servidor d’hora per internet. Fins aleshores, o si el servici no funciona, tria
**Comprova-ho amb l’hora d’este dispositiu** a **Rellotge** o ajusta l’hora des d’una caixa
durant [l’arrencada](box-status.md#clock-at-start).

Si no tens el permís **Gestiona els servidors**, tria **Inicia la sessió com a administrador**.
Primer es tancarà la sessió actual. La finestra de comprovació mostra l’hora del servidor i
la del dispositiu.

- Si la diferència supera un minut i el servidor pot ajustar el rellotge, et pregunta si vols
  utilitzar l’hora del dispositiu. Prem **Usa esta hora**. El servidor adopta l’hora
  del dispositiu i es reprenen els cobraments. Veuràs **S’ha posat en hora el rellotge del
  servidor.**
  El servidor només pot fer este ajust quan no està sincronitzat per internet.
- En cas contrari, la finestra diu **El servidor no ha pogut comprovar que la diferència amb el
  rellotge d’este
  dispositiu siga d’un minut com a màxim.** i només oferix **Tanca**. El temps que triga a
  arribar la resposta pot fer que això
  passe fins i tot si falta poc per al minut. Si els cobraments
  [esperen la confirmació de l’hora](box-status.md#clock-waiting) i el component que consulta
  l’hora d’internet no respon, la finestra indica que no es pot corregir l’hora fins que responga.

Ajustar el rellotge pot tancar la sessió del tauler. Si s’avança o s’endarrerix més de mitja
hora, es tanquen totes les sessions actives del tauler. La finestra afegeix **Torna a iniciar
sessió per a continuar.** Un avanç més menut reduïx en la mateixa mesura el temps que pot passar
una sessió sense activitat. Si s’endarrerix mitja hora o menys, les sessions continuen obertes.
Els dispositius del punt de venda mantenen la sessió.

Si el servidor rebutja l’ajust, veuràs el motiu sobre els botons.
Per exemple, si el servici que ajusta el rellotge no respon, veuràs este missatge.

**Este servidor no pot ajustar el seu rellotge perquè el servici que ho fa no respon. Si té
connexió a internet, pot ser que el servici d’hora encara corregisca el rellotge tot sol.**

Si l’hora ha canviat durant la comprovació o encara no s’ha acabat de guardar l’últim canvi, tanca
la finestra
i torna a comprovar-la.

Comprova abans l’hora del mòbil o l’ordinador. El servidor es fia del teu dispositiu.
Per això el servidor rebutja l’ajust des de la seua pantalla i hi veuràs **Esta pantalla és del
mateix servidor i mostra l’hora del seu propi rellotge.**

Cada vegada que el servidor ajusta el rellotge, la campana indica l’hora anterior, la nova i
la diferència, per exemple un avanç de dos dies i tres hores. El servidor envia un
[correu electrònic](box-status.md#emails) a qui té **Gestiona les còpies de seguretat, les actualitzacions i els certificats**. Si no pot confirmar el
canvi, l’avís mostra l’hora abans i després de l’intent. Si no pot guardar el canvi de seguida,
per exemple perquè el disc està ple, i es reinicia abans de poder-lo guardar, no hi haurà avís
ni correu per aquell canvi.

## Just després d’arrencar {#clock-at-start}

Si el servidor no pot confirmar l’hora a soles en arrencar, una persona del local pot ajustar-la
o confirmar-la des d’una caixa sense esperar un administrador. També compta com a arrencada
un reinici després d’un tall de llum, una actualització, **Reinicia el servidor** o un reinici
manual.

Ací l’arrencada dura fins que el rellotge deixa de bloquejar els cobraments. Al cap de mig
minut aproximadament, si el servidor no ha pogut confirmar l’hora a soles, veuràs **Comprova
l’hora** al final de la línia roja del rellotge als dispositius del punt de venda amb una
sessió oberta, fora de les pàgines de fitxatge i assistència.

Si la data és anterior al 28 d’octubre de 2024 o el servidor no envia registres a Hisenda,
el botó apareix a la pròxima comprovació, en uns 15 segons. Qualsevol membre del personal amb
la sessió oberta el pot prémer. La [guia d’avisos del punt de venda](till-notices.md#notices)
explica la finestra i els botons.

La caixa envia la seua hora. Si la diferència supera un minut, **Este dispositiu** ajusta
el rellotge del servidor amb l’hora de la caixa. **El servidor** conserva l’hora del servidor
siga quina siga la de la caixa si espera confirmació i la data no és anterior al 28 d’octubre
de 2024. En els altres casos, **El servidor** demana que corregisques l’hora de la caixa.
Si la diferència no supera un minut, **Sí** conserva l’hora del servidor.

Quan s’ajusta el rellotge, la campana i el correu indiquen qui ho ha fet i des de quina caixa.
Les lectures d’altres dispositius no impedixen utilitzar l’hora de la caixa.

Quan el rellotge ja permet cobrar, s’acaba l’arrencada. Una vegada internet ha confirmat l’hora,
el personal ja no la pot ajustar des d’una caixa fins que el servidor torne a esperar perquè
el rellotge ha fet un salt o Hisenda ha rebutjat una venda amb data futura.

## Quan els cobraments esperen la confirmació de l’hora {#clock-waiting}

En arrencar, **Rellotge** indica **No es pot cobrar fins que es confirme l’hora del servidor**.
Veus la data i l’hora del servidor i quants dispositius coincidixen. La campana també t’avisa.
Les comandes continuen arribant a l’estació.

Si el rellotge s’avança o s’endarrerix més d’un minut sense sincronització per internet,
també veus **El rellotge del servidor ha saltat**. Pots confirmar l’hora de la mateixa manera.

Si Hisenda rebutja una venda amb data futura sense que el servidor estiga sincronitzat per
internet, veus **Hisenda ha rebutjat una venda per la seua hora**. No n’hi ha prou que els
dispositius coincidisquen. Confirma o corregix l’hora ací o amb **Comprova l’hora** en una caixa.

Quan un nou productor del programari necessita una instal·lació fiscal nova, veus la data i l’hora
del servidor sense el nombre de dispositius. Tampoc n’hi ha prou que coincidisquen en este cas.

El servidor confirma l’hora a soles quan el [servici d’hora](box-status.md#clock-service) contacta
amb un servidor d’hora per internet. Excepte en cas de venda rebutjada o instal·lació fiscal
nova, també la confirma quan dos dispositius del punt de venda connectats coincidixen amb
el servidor, fins i tot a la pantalla d’inici de sessió.

Amb **Gestiona els servidors** pots confirmar l’hora abans des d’ací.

- Si la data i l’hora de **Rellotge** són correctes, prem **La data i l’hora són correctes**.
- O prem **Comprova-ho amb l’hora d’este dispositiu**. Si la diferència no supera un minut,
  es confirma l’hora del servidor. Si és més gran i el servidor pot ajustar el rellotge,
  **Usa esta hora** adopta l’hora del dispositiu i la confirma.

Si el component que consulta l’hora d’internet no respon, **Rellotge** ho indica. El servidor
espera a cada arrencada. Pots confirmar l’hora, però no la pots corregir fins que responga.

## El servici d’hora del servidor {#clock-service}

Quan el servidor pot consultar el servici d’hora, veus **Sincronitzat amb l’hora d’internet** o **Sense sincronitzar amb l’hora d’internet**. Si el servici no respon, la fila diu **El servidor no pot saber si el seu rellotge està sincronitzat**.

Quan el servici no manté el rellotge en hora, qui té **Gestiona les còpies de seguretat, les actualitzacions i els certificats** rep un avís només
a la campana, sense correu. L’avís explica el motiu.

- El servici està desactivat i res no manté el rellotge en hora.
- El servici està activat però no funciona i res no manté el rellotge en hora.
- El servici no ha contactat amb cap servidor d’hora i el rellotge es pot desviar. Comprova
  la connexió a internet del servidor.
- El component que permet consultar o controlar el servici no respon. Amb connexió a internet,
  el servici encara pot mantenir el rellotge en hora a soles. Només veuràs este avís al servidor
  d’un local en producció. En un portàtil o un servidor de proves no apareix.

Mentres el component que ajusta el rellotge no respon, només pots confirmar una hora ja correcta.

## Com es compara l’hora dels dispositius {#clock-witnesses}

Per a saber si el rellotge va bé, el servidor el compara amb altres rellotges. Els dispositius
del punt de venda envien l’hora aproximadament cada 15 segons amb la sessió oberta o a la
pantalla d’inici de sessió. Un dispositiu que funciona al mateix servidor no compta. Els que
compartixen una adreça de xarxa compten com un de sol. Les pantalles d’estació no envien l’hora.

Quan està sincronitzat per internet, el servidor es fia del seu rellotge. Si un dispositiu
amb la sessió oberta se n’allunya més d’un minut, mostra **L’hora d’este dispositiu és
incorrecta**.
La campana no avisa dels rellotges dels dispositius.

Sense sincronització, si dos dispositius o més coincidixen entre ells i diferixen més d’un
minut del servidor, la campana avisa qui té **Gestiona les còpies de seguretat, les actualitzacions i els certificats**. Per exemple, si dos dispositius
marquen les 21:40 i el servidor marca les 21:10, veuràs les dos lectures a l’avís. Comprova la
data i l’hora a **Estat del servidor**. El personal de les caixes no veu este avís.

Els dispositius mai no ajusten el rellotge del servidor pel seu compte.

## Correus sobre el servidor {#emails}

Si tens **Gestiona les còpies de seguretat, les actualitzacions i els certificats** i tens una adreça electrònica, el servidor t’envia un correu en
estos casos.

- Pot ser que falten factures a l’Agència Tributària. Necessites un servidor de correu propi per a
  rebre este avís. Si el servidor es reinicia, pots tornar a rebre l’avís o perdre’n un de pendent
  d’enviament.
- Queden uns 2 GB lliures o menys després d’eliminar les còpies antigues que pot eliminar.
- El disc està ple i no es pot guardar res.
- El rellotge marca una data anterior al 28 d’octubre de 2024 i no es poden registrar vendes.
- En arrancar, el servidor principal fa deu minuts que espera una resposta del servidor de reserva i
  no fa vendes ([per què espera](servers.md#waiting)). Necessites un servidor de correu propi per a rebre
  este avís. Ho torna a provar cada minut fins que el correu ix o s’acaba l’espera. Si es reinicia
  mentres espera, pots tornar a rebre’l.
- El servidor ha ajustat el rellotge o ho ha intentat sense poder confirmar el canvi.
- Ha eliminat còpies antigues per a fer espai.
- No s’ha fet una còpia per falta d’espai.
- Una còpia programada en un lloc va amb retard i l’última correcta en aquell lloc té més de dos
  dies. Després d’un dia amb el servidor encés, pots rebre el correu encara que no s’haja registrat
  cap error. Si mai no s’hi ha guardat cap còpia, els dos dies compten des del primer error. Rebràs
  un altre correu quan s’hi guarde una còpia. Per a la còpia en directe o la del servidor de reserva,
  rebràs un avís si el problema persistix i un altre quan la còpia es pose al dia.

Quan algú [descarrega una còpia de seguretat](backups.md#download), el servidor també envia un
correu a tots els administradors que tinguen adreça electrònica.

Cada persona rep un correu per problema en la seua llengua o, si no n’ha triat cap, en la del
local. Si falta connexió a internet o el servidor de correu rebutja l’enviament, per exemple
per una contrasenya incorrecta, el servidor ho torna a provar al cap d’un minut. Després espera
cada vegada més entre intents durant un màxim d’un dia. Si es resol el problema de connexió
o configuració dins d’este termini, podràs rebre el correu.

Si es talla la connexió després d’haver lliurat el missatge al servidor de correu, Waitron no
pot saber si ha sortit i no el torna a enviar. Si abans es resol el problema que ha motivat
l’avís, per exemple si s’ajusta el rellotge, deixa de provar-ho. En el cas de les còpies
eliminades, continua mentres l’avís estiga obert a la campana, com a màxim un dia.

Amb el disc ple no es pot guardar el correu que n’avisa. El servidor l’envia de seguida i ho
torna a provar cada minut mentres el disc està ple. Els altres correus, tret del de l’espera del
servidor de reserva, esperen que hi haja espai.
Si només n’alliberes una part i encara en queda poc, qui no haja rebut l’avís de disc ple
rebrà el de poc espai. Si reinicies el servidor mentres persisteix el problema de disc
o rellotge, o mentres encara no hi ha espai per a una còpia, pots tornar a rebre el mateix correu.

Un servidor connectat a Cloud i sense servidor de correu propi pot enviar
avisos de poc espai, còpies, actualitzacions que han tornat a la versió anterior i
correccions de l’hora. Per a rebre els de factures que poden faltar a l’Agència Tributària, de disc ple,
de rellotge inutilitzable o d’un servidor principal que espera el de reserva, configura el teu servidor a **Sistema → Correu electrònic**.

Cada ajust del rellotge té el seu correu. Si se’n fa un altre en menys d’un minut, el primer
avís queda resolt. Una vegada resolt, si el servidor de correu rebutja definitivament l’adreça
d’un responsable, no es torna a intentar l’enviament a aquella persona. Si el servidor es
reinicia durant el minut abans que el correu entre a la cua, es perd el correu. L’avís queda
a **Avisos**, a la pestanya **Resolts**.

Amb una data anterior al 28 d’octubre de 2024, el servidor normalment no pot enviar el correu
perquè no pot comprovar el certificat del servidor de correu.

## Quan l’import de la targeta no coincideix {#card-amount-mismatch}

Abans de cobrar res més, compara els dos imports de l’avís, el que ha demanat Waitron i el que
ha comunicat el proveïdor de la targeta. Comprova el càrrec al tauler del proveïdor.

## Passa a En servei des de Preparació {#go-live}

Un servidor de preparació passa a En servei des de la pàgina **Passa a En servei**, no des d’Estat del servidor. Seguix [Passa a vendes reals](going-live.md). Si el servidor no té connexió a internet o li falta espai, el botó d’eixa pàgina obri Estat del servidor, on pots [comprovar la xarxa](box-status.md#network) o [alliberar espai](box-status.md#free-space).

## Com apagar este servidor {#shutdown}

Si el servidor principal funciona sol i no envia còpies a Waitron Cloud, pots apagar-lo quan tens les
còpies activades i almenys una destinació guardada. Si tens una clau de còpia numerada i cap
configuració de còpies guardada, pots descarregar la còpia.

Obri **Estat del servidor → Servidor** i tria **Apaga este servidor**. Introduïx la contrasenya
d’administrador quan te la demane. Si no en tens, definix-ne una abans a **Configuració del
compte**.
Demana a les persones de la llista que registren la sortida abans de continuar.

El paquet de recuperació conté la clau mestra que necessitaràs per a restaurar les dades.
Si tens el permís **Gestiona les còpies de seguretat, les actualitzacions i els certificats**, pots imprimir-ne una altra còpia. Tria **Imprimix
el paquet de recuperació** i introduïx la clau mestra.

Si el principal té un servidor de reserva incorporat, tria **Traspassa al servidor de reserva**
per a obrir **Servidors** i traspassar-li el servici. Si tries **Comprova i apaga**, les vendes
queden en pausa fins que tornes a engegar el principal i un administrador el torne a obrir.

Deixa els dos servidors encesos mentres Waitron comprova la còpia final i envia l’última
actualització al de reserva. Si la comprovació queda en pausa, llig el motiu i tria
**Torna a comprovar**. Amb el principal apagat, el de reserva pot avisar que no hi pot contactar.

Waitron posa la faena en pausa, guarda una còpia completa a cada destinació guardada i comprova
cada còpia. Si no tens cap destinació guardada, tria **Descarrega la còpia comprovada**.
Si la descàrrega s’encalla, torna a prémer **Descarrega la còpia comprovada**.

Comprova el nom i la mida del fitxer a Descàrregues. Conserva el fitxer i la clau mestra junts
en un lloc accessible des del pròxim servidor. Confirma-ho amb **He guardat la còpia**.

Després de la comprovació, Waitron demana al servidor que s’apague. La pàgina pot perdre la
connexió. Si veus **Ja es pot apagar** o el servidor continua encés després de la petició,
apaga’l manualment.

Si falla la comprovació, llig el motiu. Tria **Torna a fer la còpia** per a fer-ne una de nova
o **Cancel·la i reprén la faena** per a mantenir el servidor obert. Tria **Apaga igualment**
només si l’has d’apagar abans de tenir una còpia comprovada. Espera que acabe l’apagada.
Si més endavant restaures les dades, pot ser que necessites una còpia anterior.

Si **Estat del servidor** indica una destinació, comprova la carpeta o l’emmagatzematge fora
del servidor. Si fallen diversos enviaments, veuràs la primera destinació que ha fallat segons
l’ordre de **Còpies de seguretat**. Obri **Còpies de seguretat** per a veure el resultat de
cadascun.

Si tens una còpia en directe a la ubicació de la còpia de seguretat, deixa el servidor encés fins
que Waitron confirme que l’última actualització hi ha arribat. Si la comprovació queda en pausa,
comprova la connexió amb la ubicació de la còpia de seguretat i tria **Torna a comprovar** per
continuar amb la mateixa còpia.

Si has de reiniciar la còpia en directe o canviar-ne la configuració, tria **Cancel·la i reprén
la faena**, obri **Còpies de seguretat** i resol el problema abans de tornar a intentar l’apagada.

Si s’esgota el temps per a enviar la còpia completa fora del servidor, tria **Continua esperant**
per seguir amb la mateixa còpia. Si l’opció caduca, torna a fer la comprovació per a obtenir
una còpia nova. Deixa el servidor encés durant la comprovació.

Quan torne a arrencar, inicia la sessió per HTTPS i tria **Continua venent en este servidor**
per a tornar-lo a obrir. Si un altre servidor ha assumit el servici, tria **Mantín-lo parat**.
