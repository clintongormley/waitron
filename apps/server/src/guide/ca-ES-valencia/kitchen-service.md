# Servici a les estacions

Quan un comensal necessita una atenció especial, has de saber quin plat és el seu i què ha d’evitar.
Registra el comensal i assigna-li els plats a la [finestra d’al·lèrgies](products.md#table-allergies)
de la taula. L’estació rep les instruccions juntament amb els plats que ha de preparar.

Per a practicar un pagament amb targeta en un servidor de demostració o de preparació, usa el
[lector de targetes de demostració](card-readers.md#demo-card-reader).

Per a cobrar tot o part d’un compte de taula, obri **Cobra** i usa la
[finestra de cobrament](table-service.md#pay-window).

Per a repartir un cobrament del Taulell entre comensals, consulta
[Repartix un compte del Taulell](table-service.md#counter-part-payments).

Després de l’últim cobrament, consulta [Tria els documents després de cobrar](table-service.md#settlement-document)
per a imprimir un tiquet o enviar-lo per correu electrònic.

## Estació de preparació {#device-station}

A **Dispositius**, edita la caixa on prens les comandes. En **És esta caixa en una estació de preparació?**,
tria una estació. Els plats d’esta estació es preparen ací mateix. No se n’imprimix cap tiquet
ni es mostren a les pantalles de cuina. Tria **No** per a enviar els plats a la cuina com de costum.
Configura cada caixa per separat, encara que compartisquen perfil.

A les pantalles de cuina, inclosa **Prepara ara**, les quantitats dels extres que hi ha sota un plat
són per ració. Si sota **2 × Croqueta** veus **2 × Llima** i **250 g Formatge**, en total
necessites quatre llimes i mig quilo de formatge.

La previsualització del Taulell i els tiquets impresos de la cuina també mostren els extres per ració. La quantitat va després del nom,
com a **Llima × 2**.

## Torna a enviar una comanda del taulell si se’n perd la resposta {#counter-send-retry}

Si la caixa no pot confirmar l’enviament d’una comanda del taulell, torna-ho a provar sense tocar
la cistella. Si el primer enviament ja havia arribat al servidor, en tornar-ho a provar reps
el resultat original i la caixa dona la comanda per feta. No s’imprimix cap altre tiquet d’estació
ni cap altre resguard amb el número de recollida. Mentre el servidor no tinga espai en el disc,
rebutja el nou intent i la caixa diu que no s’ha guardat la comanda, encara que el primer enviament
ja haguera arribat al servidor.

## Llig les instruccions sobre al·lèrgies de cada plat {#allergy-copies}

Un plat assignat porta el nom del comensal, els al·lèrgens que ha d’evitar i la seua nota per a l’estació.
Per exemple, l’Àlex evita la llet i demana una paella a part. Sota el plat de l’Àlex veus este bloc
d’instruccions i al tiquet o a la targeta de la pantalla hi ha una marca d’al·lèrgia. Si un extra
va a una altra estació, aquella estació rep les mateixes instruccions del comensal.

A **Estació** pots continuar llegint l’avís sota el plat després de marcar-lo com a **A punt**.

Si el plat és compartit, llig **Per a la taula**. Si la Maia evita la llet i els ous i el plat
només conté llet, veus el nom de la Maia amb la llet. La llista també inclou les coincidències
dels extres. Al taulell veus la mateixa llista sense la capçalera de la taula. Si no hi ha cap
coincidència, el plat no porta cap avís.

Busca **Per a Àlex** i llig la llista sencera a **Al·lèrgies**. **Enviat igualment** vol dir
que el cambrer ha confirmat la mateixa coincidència per a l’Àlex, inclosos els tipus concrets
de fruits de closca o cereals. Hi pot haver una coincidència sense esta etiqueta. Per exemple,
pot haver canviat un extra des que el cambrer ha confirmat la comanda.

Al tiquet imprès, la línia **Conté** de sota de cada plat enumera els al·lèrgens que declara.
Si l’extra es prepara amb el plat, els seus al·lèrgens van després del nom de l’extra. Si es prepara
en una altra estació, ixen al tiquet d’aquella estació. Si falta la línia **Conté**, igual que
si falta la informació nutricional, no pots donar per fet que el plat siga apte. Comprova-ho
amb el cambrer abans de preparar-lo.

El bloc del comensal conserva les instruccions que l’estació va rebre al principi. Els canvis
posteriors al comensal o a la carta no les substituïxen automàticament a la targeta del plat,
al passe ni a les reimpressions. La línia **Conté** mostra els al·lèrgens publicats del plat
quan es va fer el tiquet. Quan el tornes a imprimir, es tornen a consultar.

## Llig i confirma una correcció {#corrections}

Si el cambrer canvia les instruccions d’un plat que la teua estació encara ha de preparar o lliurar,
reps l’avís **S’ha canviat l’al·lèrgia** amb el bloc nou. Si lleves l’assignació, el plat passa a ser
compartit. Quan ja no queda cap avís, reps **S’ha llevat l’al·lèrgia**. Les impressores configurades
per a l’estació també imprimixen un full de correcció.

Si afiges o lleves un extra o corregixes els al·lèrgens d’un plat amb **Actualitza ara** a **Edita el producte**,
també pot canviar l’avís de coincidència. Si canvia per a un plat que l’estació encara té pendent,
reps una correcció i la còpia original es queda amb el plat.

Un canvi de nom també genera una correcció si el nom figura a l’avís. El full **TRASLLADAT**
mostra l’avís vigent. Quan un compte passa al taulell sense resposta sobre les al·lèrgies,
la cuina conserva l’últim avís compartit sense la capçalera de la taula. La primera resposta
al taulell també s’aplica als plats pendents de tandes anteriors.

Abans de confirmar la correcció, llig-la al costat del plat original. Per exemple, si la nota
de l’Àlex canvia a Estris nets, la targeta original conserva Paella a part i l’avís diu Estris nets.
Quan el confirmes, l’avís desapareix i la targeta original es manté. Si no confirmes un avís
d’al·lèrgia, el pots consultar encara que es reinicie el servidor o comence una altra jornada.

La correcció només afecta la quantitat pendent de servir. Si ja s’ha servit o anul·lat tot el plat,
no reps cap avís d’al·lèrgia nou. Si el plat canvia d’estació, la còpia original l’acompanya,
amb una correcció si les instruccions actuals són diferents.

Si es canvia o se suprimix la nota de la comanda per a l’estació, la teua estació rep un sol avís
amb tots els plats afectats. **D’acord** el tanca. Cada impressora d’estació imprimix un sol full
amb els plats de les estacions que atén. Si un grup té més d’un compte afectat, cada estació rep
un avís i cada impressora imprimix un full amb els números dels comptes. Llig la llista
abans de confirmar l’avís.

Si el servidor rebutja **D’acord** perquè no té espai en el disc, l’avís es queda a la pantalla.
Avisa un responsable i seguix les instruccions de l’avís fins que el pugues confirmar.

## Relaciona els canvis de nom amb les comandes originals {#party-names}

Els fulls de correcció mostren el nom actual del grup al costat del número de comanda.
Si el personal posa, canvia o esborra el nom d’un grup amb plats pendents a les estacions,
cada impressora afectada rep un full **NOM MODIFICAT**. Busca els números de comanda als tiquets
originals i usa el nom que hi ha després d’**Ara**. El full canvia el nom. No cal tornar
a preparar els plats.

## Conserva les instruccions anticipades d’EN ESPERA amb els plats {#held-work}

Si tota la targeta està en espera, llig **Al·lèrgia a la taula** sota la capçalera. La franja
mostra cada comensal que ha indicat una al·lèrgia i els al·lèrgens que evita, encara que cap
plat no en continga. Si el cambrer canvia una resposta, la franja mostra la nova resposta.
No hi ixen les notes dels comensals. Mentre un plat està en espera, només hi veus la nota
del comensal si l’estació ha rebut un tiquet **EN ESPERA** per avançat.

Quan un plat arriba en un tiquet **EN ESPERA** anticipat, l’estació conserva la còpia de les
instruccions sobre al·lèrgies que ha rebut amb el tiquet i rep correccions mentre tinga plats
pendents de servir. Si no ha rebut cap tiquet anticipat, rep la primera còpia quan es dona
l’ordre de preparar el plat.

Si l’estació té activat **Imprimix per avançat els grups en espera** quan un grup passa a estar
en espera, rep el tiquet **EN ESPERA**. Una altra estació amb la mateixa opció pot començar a
rebre els fulls del grup més tard. Si s’hi trasllada un plat en espera, rep un tiquet **EN ESPERA**.
Si s’hi afig un plat en espera al grup, rep un full **ESPERA MODIFICADA**. Si ja ha rebut un
full d’espera del grup, continua rebent estos fulls, les correccions i el tiquet **PREPAREU ARA**
encara que es desactive l’opció. Les altres estacions imprimixen la seua part sense marca quan
es dona l’ordre de preparació. Fins i tot en una impressora compartida, només les seccions que ja
han rebut un full d’espera porten la marca **PREPAREU ARA**.

Donar l’ordre de preparar els plats en espera a la mateixa estació no duplica cap correcció
d’al·lèrgia que ja hages rebut.

## Llig la capçalera d’un grup al tiquet d’estació {#group-headings}

La capçalera del grup indica, per ordre de servici, a quin torn pertanyen els plats de sota.
Per exemple, **GRUP 3 · ENTRANTS, PRINCIPALS**. Quan tornes a imprimir el tiquet, hi ixen
els que hi ha en aquell moment.

## Torna a imprimir l’original i revisa els avisos {#reprints}

Waitron no imprimix un tiquet pendent quan tots els seus plats ja s’han servit o anul·lat. Una reimpressió que demanes sí que s’imprimix. Un tiquet ja enviat a la impressora pot eixir tard, així que comprova si els seus plats ja s’han servit o anul·lat. Una anul·lació, un trasllat, una nota de la comanda o un canvi que Waitron no haja pogut relacionar amb cap tiquet es pot imprimir sense el tiquet original.

La reimpressió repetix el bloc d’al·lèrgies original. No genera cap altre avís de correcció.
Revisa a part els avisos pendents de l’estació. Si repartixes plats entre comptes, cada còpia
es queda amb els plats que l’estació ha de preparar i es conserven les instruccions del comensal.

A la capçalera hi ha l’hora de la reimpressió (`*** REIMPRESSIÓ 15:20 ***`). A la dreta
veuràs l’hora en què es va enviar el primer plat. Llig totes dos hores
en el fus horari del local.

## Mantén els plats visibles fins al final del servici {#service-lifetime}

Un compte cobrat encara pot tindre plats pendents de servir. El passe i el seu monitor els
mantenen visibles fins que els marques com a servits o acabes el servici de la taula. Si
mous un compte cobrat al taulell, els seus plats es mantenen fins que es lliura la comanda, com s’explica més avall.
Al passe no hi ha cap acció a part per a marcar els plats com a fets o retirats. Mentre esperen
que els servisques, els plats a punt conserven l’etiqueta **A punt** i les marques de retard.
Si unes taules s’han afegit a un altre grup, els plats dels comptes cobrats es queden al passe
fins que acaba el servici del grup que es manté.

A la taula, el plat continua marcat com a **A punt** a la finestra de detall fins que el marques
com a servit. A dalt de la comanda, els plats enviats indiquen quant fa que cadascun està a punt.
Així veus què falta servir. **Servix-ho tot** a la capçalera d’un grup que ja s’ha manat
preparar marca com a servits tots els plats de sota.

A **Taules**, usa l’indicador de plats a punt de cada estació per a triar què hi has de recollir.
Una ració a pes o per mesura compta com a **1** i tres racions senceres com a **3**.
Per a veure els plats d’una estació a totes les teues zones de taules, toca **Taules** per a obrir
**Totes les zones**. A **Cuina**, toca l’estació. Si veus dos opcions, toca **Per recollir**.
Primer ixen els plats que fa més temps que esperen. Toca **Recollit** per a marcar com a servits
els plats de la fila que ja estan del tot a punt. Si un plat té parts en dos estacions, el pots
recollir quan totes dos parts estiguen a punt i **Recollit** marca tot el plat com a servit.
Toca la fila per a obrir la comanda de la taula. A la llista de la sala, **Recollit** inclou tots
els plats de la taula que estan del tot a punt.

Si servixes un dels dos plats d’una línia, el passe mostra el que falta servir. Si ho desfàs,
es recupera la quantitat servida sense reiniciar el temps de preparació de l’estació ni el temps
que fa que està a punt. La quantitat anul·lada ja no compta com a pendent de servir encara que
es continue cobrant al compte.

Una comanda del taulell continua visible després de cobrar-la fins que la reculls o la tanques.
Quan mous al taulell un compte cobrat d’una taula, passa a ser una comanda del taulell. Cada estació amb plats pendents rep un avís del trasllat al taulell
i imprimix un full **TRASLLADAT** si té activat **Imprimix un avís quan els plats enviats canvien de taula**.
Els plats es queden al passe fins que es lliura la comanda. Cada passe només gestiona les estacions
i les zones de servici que té assignades. Si una targeta inclou un plat d’una altra estació, el veus
atenuat, tret que el passe amague els plats d’altres estacions. Consulta
[Treballa al passe](kitchen-service.md#pass-screen).

Tu tries quan dones l’ordre de preparació des de la caixa. No hi ha cap mode únic per a tot el local.

Per a ajustar quan l’estació assigna a un plat els estats **Demora**, **Retard** o **Oblidat**,
edita-la a **Estacions de preparació** i obri
**Pantalla d’estació**. A **Demora a partir de**, **Retard a partir de** i **Oblidat a partir de**,
usa − o + o escriu els minuts. Cada temps ha de ser superior a l’anterior.
**A punt sense recollir** compta des que el plat està a punt. Passat este temps, es ressalta
la fila **Per recollir** de la taula. Consulta
[Mira quines taules tenen plats a punt](table-service.md#ready-bar).

Per a configurar una estació nova, obri **Estacions de preparació** i tria **Afig una estació**.
Obri **Tiquets**, **Quan està tancada** o **Pantalla d’estació** per a canviar els ajustos abans de guardar.

A l’editor de l’estació, obri **Tiquets** per a triar com s’imprimixen els plats iguals, si s’imprimixen
per avançat els grups en espera i quan pots canviar un plat enviat. Els camps són
**Plats iguals en un tiquet d’estació**, **Imprimix per avançat els grups en espera** i
**Canvis després de l’enviament**. En este últim, tria **No permesos**, **Només en espera**
o **En espera o sense començar**. Amb **En espera al passe** tries si els plats esperen que el passe
en mane la preparació. Consulta [Fes que una estació espere el passe](kitchen-service.md#station-waits).
**Tanca per hui** proposa d’entrada l’estació triada a **Si es tanca per hui, envia els plats a**.
Si ni el plat ni cap dels seus extres han anat a cap estació, pots canviar el plat siga quina siga
la configuració de les estacions.

Si ets supervisor, [tria una estació al Calendari](opening-hours.md#station-hours) per a consultar
la regla **Canvis després de l’enviament**.

## Treballa a la pantalla d’estació {#kitchen-screen}

Toca **Taules** i, a **Cuina**, toca la teua estació. Si veus dos opcions, toca **Pantalles de cuina**.
A dalt veuràs el nom de l’estació. Per a canviar d’estació, toca’n una altra damunt del tauler.
Per a tornar a **Totes les zones**, toca el botó de tornar enrere. Si la vora d’una fila es difumina,
llisca-hi el dit de costat per a veure més estacions o columnes. Si uses un teclat, busca
l’estació amb les fletxes i prem Retorn o la barra d’espai per a obrir-la.

Quan hi ha plats en cua o en preparació en una estació, **Cuina** indica quants n’hi ha **a la cuina**.

A la pantalla d’estació veus una targeta per cada grup de plats que envia una taula i una per cada
comanda de taulell. A dalt hi ha el nom curt de la taula o **Taulell** i, davall, el número de comanda.
Si hi ha més d’un punt de recollida, la targeta i el tiquet de cuina indiquen el departament de recollida de les comandes en línia.
Si hi ha més d’un compte, busca cada número de comanda al costat de la taula o de l’etiqueta.
Si a la capçalera i al tiquet de cuina hi diu **Per a emportar**, empaqueta la comanda.
El plat menys avançat determina la columna de la targeta (**En cua**, **En preparació** o **A punt**).
La primera targeta és la que fa més temps que espera. Els minuts compten des que s’ha enviat el primer
plat a esta estació. A **A punt**, compten des de l’última vegada que s’ha marcat un plat com a preparat.
Toca la capçalera d’una columna, on veus quantes targetes hi ha, per a plegar-la en una franja estreta
amb el nom i el recompte (**A punt · 3**). Torna-la a tocar per a obrir-la.

Toca **Comença** quan comences un plat i **A punt** quan l’acabes. Si una fila té més d’una ració,
el botó les mou totes alhora. **Comença tots** posa en marxa els plats que encara són a la cua.
Quan ja s’estan preparant, **Tots a punt** marca com a preparats els plats que queden.

Si marques un plat com a preparat per error, toca **Desfés** al costat del plat per a tornar la fila a
**En preparació**. A la columna **A punt**, **Torna a En preparació** hi torna tots els plats de la targeta.

Quan toques un botó de la targeta, tens cinc segons per a tocar **Desfés** a baix de la mateixa pantalla.
Només tornen enrere els plats que acabes de moure. Si un altre cuiner ja ha canviat l’estat d’un
plat, el plat es queda en el nou estat.

Fixa’t en tot el contorn i en l’etiqueta dels minuts. A mesura que els plats esperen, passen a ambre
i després a roig. El verd indica que la targeta és a **A punt** i encara no ha superat el límit de
retard. Si el dispositiu permet el moviment, el contorn d’una targeta oblidada batega.

Abans que ningú comence cap plat de la targeta, toca **Mou…** i tria una altra estació.
També pots moure plats en espera. Comprova els noms abans de confirmar. Si el servidor rebutja
un compte, la finestra mostra els plats d’aquell compte i els que encara queden per moure.

Si tots els plats són en espera, la targeta té el contorn discontinu i no mostra els minuts.
Hi diu **En espera pel cambrer** fins que el cambrer [en demana la preparació](kitchen-service.md#request-cooking).
Quan ja l’ha demanada per a tots els plats i el passe encara no els ha enviat, hi diu **Pendent del passe**.
D’entrada la targeta és al final d’**En cua**, sota la capçalera **En espera**, que només apareix si hi
ha plats en espera. Si tens visible la columna **En espera**, també hi veuràs la targeta.

La primera columna, **Resum**, mostra la quantitat de cada plat que hi ha en cua o en preparació.
Així veus de seguida quants n’has de començar de cada plat. Davall hi ha la quantitat addicional en espera
(per exemple, **Espatlla de porc 1** i, davall, **2 en espera**). Primer veus els plats dels quals
queda alguna ració per preparar. La capçalera indica quants són. Com a les altres columnes, toca la
capçalera de **Resum** per a plegar-la. A **Columnes** pots moure-la o amagar-la.

Si no hi caben totes les columnes actives, la pantalla en mostra una cada vegada. Les columnes passen
a ser pestanyes en el mateix ordre, amb el nom damunt del recompte. D’entrada les targetes en espera no
tenen columna pròpia. La capçalera **En espera** és dins d’**En cua**. Veuràs la primera pestanya fins
que en toques una altra. Una columna amagada no té pestanya. La pestanya d’una columna plegada mostra
les targetes igualment. Si obris una columna plegada i ja no hi caben les altres, la pantalla passa a
pestanyes i et mostra la que acabes d’obrir. Per a tornar a veure les columnes de costat, amaga’n a
**Columnes** fins que hi càpien. Si una columna té alguna targeta amb retard, veuràs una barra roja
sota la pestanya o, si la columna està plegada, a la part superior de la columna.

En una pantalla de cuina, obri **☰ → Estacions**. Si controles més d’una estació, tria **Pestanyes**
per a treballar d’estació en estació o **Tot junt** per a veure tota la faena alhora. A **Pestanyes**,
el número al costat de cada nom indica quants plats queden per preparar. Un punt roig t’avisa
que hi ha faena amb retard. Si té un halo, hi ha faena oblidada. L’halo parpelleja tret que tingues
el moviment reduït activat. Si queden pestanyes fora de la pantalla, a cada extrem veuràs l’avís
més urgent d’aquell costat. A **També en esta comanda** veus els plats relacionats de les altres
estacions que controles o seguixes. Els problemes d’impressió i els canvis a les comandes de les
estacions que controles es veuen a totes les pestanyes. A **Tot junt**, cada targeta indica quina
estació prepara els plats. En este tauler, els punts al costat d’un plat a **Resum** indiquen
quines estacions es repartixen el total.

A **Tot junt**, toca el nom de l’estació amb la fletxa avall damunt del tauler i tria **Tanca per hui**
o **Obri per hui**. El número al costat d’una estació oberta indica quants plats queden per preparar.

Usa el botó de tancar o obrir de l’estació seleccionada. A **Pestanyes**, el botó diu el nom
de l’estació, per exemple **Tanca Cuina per hui**. Toca **Columnes** per a organitzar les columnes de
l’estació. A la caixa també veus quantes targetes porten retard.

La finestra **Columnes** mostra **Resum**, **En cua + En espera**, **En cua**, **En espera**,
**En preparació** i **A punt**. Canvia’n l’ordre amb les fletxes i usa **Mostra** per a mostrar
o amagar una columna. D’entrada veus En cua + En espera (amb la capçalera **En cua**), En preparació
i A punt. En una pantalla ampla també veus **Resum**. En una de més estreta, activa-la a **Columnes**.
Si també actives la columna **En cua** per separat, la columna combinada es diu **En cua + En espera**.
Si tens prou espai, pots separar **En cua** i **En espera** en dos columnes. Activa-les totes dos
i desactiva **En cua + En espera**. Mentre hi haja alguna targeta a la pantalla, veus totes les
columnes actives encara que estiguen buides. Si dos columnes actives contenen les mateixes targetes,
les veuràs a totes dos. Per exemple, si actives **En cua + En espera** i **En espera**, veuràs les
targetes en espera a totes dos. Els canvis es veuen de seguida. Toca **Fet** per a tancar la finestra.
Este dispositiu recorda l’ordre, les columnes visibles i les plegades de cada tauler encara que
reinicies la pantalla. Les targetes de les columnes amagades encara compten a la fila de dalt.
Si les amagues totes, la fila i el botó **Columnes** continuen visibles per a poder tornar a mostrar-ne.

A cada targeta veus la nota de la comanda per a l’estació i els problemes d’impressió. A la caixa també
hi tens **Torna a imprimir** i, quan la comanda està pagada i pendent de recollida, **Recull**.
En una pantalla d’estació on ningú no inicia sessió no veuràs cap dels dos botons.

Si falla la impressió d’una correcció d’un plat, toca **Torna a imprimir** a la caixa per a veure
quins plats queden a la comanda. L’avís desapareix quan el tiquet nou s’imprimix a la mateixa
impressora de la mateixa estació. Si la targeta ja no hi és, obri **Impressores** i tria **Torna a imprimir**
al full que ha fallat per a reenviar-lo a la impressora original. Si falla la impressió d’un avís
d’al·lèrgia, ho veuràs a l’alerta de la impressora. Obri **Impressores** i tria **Torna a imprimir**
al full que ha fallat per a tindre les instruccions actualitzades en paper.

Quan el cambrer marca un plat com a servit, desapareix de les pantalles d’estació. Si només n’ha
servit una part, encara veus la quantitat que queda per servir.

En una pantalla de cuina, obri **☰ → Estacions** per a triar de què t’encarregues ací. Tria **Controla**
per a les estacions on prepares plats, **Seguix** per a veure els plats relacionats a **També en esta comanda**
o **Amaga** per a amagar una estació ací. Per exemple, controla Cuina i seguix Embotits per a veure
com va la seua part de la mateixa comanda. Si només fas seguiment d’estacions, veuràs les comandes
a la pantalla del passe en mode **Només lectura**. Les opcions es guarden en este dispositiu.
Sense **Marca els plats com a preparats**, pots seguir les estacions però no les pots controlar.
Per a triar **Amaga** a l’última estació visible, primer tria **Seguix** o **Controla** en una altra.

A la pantalla **Estació** de la caixa, **Ix amb Brasa i Pastisseria** vol dir que estes estacions
tenen plats del mateix grup per al passe. A l’editor de l’estació, l’opció **Mostra també els plats de la comanda d’altres estacions**
s’aplica als tiquets i a la pantalla **Estació** de la caixa.
[Fes que una estació espere el passe](kitchen-service.md#station-waits)

## Treballa al passe {#pass-screen}

Obri **Totes les zones** i tria **Passe** o **Pantalla del passe** a **Cuina**. Desplaça’t cap avall
per a veure les columnes o toca **Columnes** per a triar quines veus. Amb el botó de tornar enrere
tornes a **Totes les zones**.

Quan hi ha plats a punt per a eixir del passe, **Cuina** indica quants n’hi ha **per traure**.

Al passe veus una targeta per cada grup de plats que envia una taula, amb tots els comptes de la taula,
i una per cada comanda de taulell. D’entrada veus les columnes **Per enviar**, **En preparació** i
**A punt**. La targeta avança a mesura que avancen els plats. Si tots els plats són en espera, la targeta
és al final de **Per enviar**, sota la capçalera **En espera**, que només apareix si hi ha plats en
espera. Si el passe mostra la columna **En espera**, també hi veus la targeta. La targeta és a **Per enviar**
mentre tinga plats pendents d’este passe, a **En preparació** mentre els plats siguen a les estacions
i a **A punt** quan tots estiguen a punt. Si actives **Resum** a **Columnes**, apareix en primer lloc.
El resum exclou els plats atenuats i compta els altres com a la pantalla d’estació. Sota la quantitat
veus els plats en espera o pendents del passe com a plats **en espera**.

A dalt veus el [nom curt](table-service.md#short-names) de la taula, com ara **T4** o **T4+T5** si
has ajuntat taules. Davall veus el número de comanda. Si hi ha més d’un compte, cada número de comanda
és al costat de la taula o de l’etiqueta. Les targetes pendents d’enviament tenen el contorn discontinu.
Hi diu **En espera pel cambrer** fins que el cambrer en demana la preparació. Després, a la capçalera
hi veus **Demanat fa 1 min**. **A punt 3 min** compta des que l’últim plat ha quedat a punt.

Fixa’t en tot el contorn i en l’etiqueta dels minuts. Passen a ambre i després a roig a mesura
que els plats esperen. Una targeta d’**A punt** amb retard també es torna roja. Si fa massa temps
que s’ha enviat un plat, hi diu **Oblidat**. A la caixa, la fila damunt de les columnes compta les
targetes roges (**2 amb retard**). Cada plat indica l’estat i l’estació, com ara **En preparació · Brasa**.
Si ja has enviat un altre plat de la targeta a preparar o està pendent del passe, als plats que continuen
en espera hi diu **En espera**.

Si [l’estació espera el passe](kitchen-service.md#station-waits), no prepares el plat fins que el passe
l’envie. Quan el cambrer [en demana la preparació](kitchen-service.md#request-cooking), la targeta passa
a **Per enviar** i al plat hi diu **Pendent del passe · Brasa**. Toca **Envia ara** a la targeta per a enviar
a les estacions els plats pendents d’este passe. La targeta passa a **En preparació**. Si la taula ha
canviat des de l’última lectura de la pantalla, no s’envia res. Veuràs **No s’ha pogut fer l’acció. La pantalla s’ha actualitzat.**

Si en un plat pendent d’este passe hi diu **Brasa està tancada per hui: este plat no es pot enviar**,
**Envia ara** queda desactivat per a tota la targeta. Des de la caixa pots moure el plat a una altra
estació o obrir Brasa per hui. En un extra que va a una estació pròpia hi pot dir **Brasa està tancada: «Envia ara» l’envia igualment a esta estació**.
Este extra no bloqueja **Envia ara**.

Els plats que cobrix este passe es veuen sense atenuar fins que una de les seues estacions espera
el passe o alguna targeta conté un plat que el passe cobrix i que s’ha enviat a esperar el passe.
Mentre es done alguna de les dos condicions, veus amb tota la intensitat els plats pendents d’este
passe. Veuràs atenuats els plats de les seues estacions que no esperen el passe i els plats enviats
abans que l’estació començara a esperar-lo. Hi dirà, per exemple, **En preparació · Ja està en Barra**.
Un plat d’una estació o zona de servici que este passe no cobrix només apareix si compartix targeta
amb un plat que sí que cobrix. El veuràs atenuat i, mentre espere el seu passe, hi dirà
**Barra: pendent del seu passe**. Els plats atenuats només hi són a títol informatiu.

A **Perfils de dispositiu**, tria una pantalla i les seues estacions i zones. Les opcions s’apliquen
a tots els dispositius amb este perfil. Tant a la vista del passe com a la pantalla del passe
(només lectura), desactiva **Mostra al passe els plats de les altres estacions** per a amagar els plats
atenuats. Al passe, toca **Columnes** per a triar les columnes i ordenar-les.

Quan canvies al passe, espera que aparega el tauler del passe abans de tocar **A punt**.

A cada targeta d’**En preparació**, toca **A punt** per a marcar com a preparats els plats enviats a totes les
estacions, fins i tot els que este passe amaga. S’aplica a tota la targeta, també a les comandes de
taulell i als plats sense torn. Els plats en espera o pendents del passe es queden com estan.
Per a usar **Envia ara** i **A punt**, [configura el perfil del dispositiu](kitchen-service.md#station-waits).

Quan toques **Envia ara**, tens cinc segons per a tocar **Desfés** a la mateixa pantalla. Si algú ja
ha començat a preparar un plat o si una impressora que ha rebut el tiquet està desactivada o s’ha
eliminat, la targeta es queda com està. Quan desfàs **Envia ara**, la targeta torna a **Per enviar**.
Cada impressora que ha rebut el tiquet imprimix **ORDRE DE PREPARACIÓ ANUL·LADA · EN ESPERA**
per a cada plat, amb l’avís d’al·lèrgia vigent, si n’hi ha. Els plats idèntics poden compartir full.
Si tornes a enviar els plats i l’avís ha canviat, es pot tornar a imprimir.

Quan toques **A punt**, tens cinc segons per a tocar **Desfés** a la mateixa pantalla. Cada plat torna
a l’estat anterior, també a les estacions amagades. Els plats que ja estaven a punt hi continuen.
Si algú ja ha servit o mogut un dels plats que has marcat com a preparats, tota la targeta es queda com està.
Un canvi a la taula, com ara afegir un torn de plats, també pot impedir que desfaces **A punt** per a un torn.

A la caixa, si la targeta no està en espera, també hi tens **Torna a imprimir** per a cada compte.

Una **Pantalla del passe** dedicada indica **Només lectura** i s’obri amb **Per enviar**, **En preparació**
i **A punt**. Toca la capçalera per a plegar una columna durant esta visita. Quan tornes a obrir el
tauler, veuràs de nou la faena. Al perfil del dispositiu, tria **Passe** o **Pantalla del passe**.
En una pantalla de **Taules** estreta, obri **Totes les zones** i tria **Passe** o **Pantalla del passe**
a **Cuina**. A la caixa, totes dos vistes tenen **Columnes** i conserven la disposició que has guardat.

Toca la capçalera d’una columna per a plegar-la en una franja estreta amb el nom i el recompte.
Torna-la a tocar per a obrir-la. A **Columnes**, al final de la fila damunt de les columnes, tens
**Resum**, **En espera + Per enviar**, **En espera**, **Per enviar**, **En preparació** i **A punt**.
Amb les fletxes puges o baixes una columna a la llista. El passe les mostra en este ordre.
Amb **Mostra** mostres o amagues la columna i amb **Fet** tanques la finestra.

Al tauler, **En espera + Per enviar** té la capçalera **Per enviar** i les targetes en espera al final.
Si tens prou espai, pots separar **En espera** i **Per enviar** en dos columnes. Activa-les totes
dos i desactiva **En espera + Per enviar**. Les columnes actives es veuen encara que estiguen buides.
Si dos columnes actives contenen les mateixes targetes, les veuràs a totes dos. Per exemple, amb
**En espera + Per enviar** i **Per enviar** actives, les targetes per a enviar apareixen a totes dos.
Este dispositiu recorda l’ordre, les columnes visibles i les plegades de cada tauler. Només si
les columnes actives no caben a la pantalla, el passe les mostra com a seccions d’una sola llista,
en el mateix ordre. Toca la capçalera d’una secció per a plegar-la.

## Canvia la mida del text o consulta l’ajuda en una pantalla de cuina {#kitchen-help}

Per a llegir el tauler de més lluny, obri **☰ → Mida del text** i tria **Gran** o **Molt gran**.
Tria **Normal** per a tornar a la mida inicial. El dispositiu manté la mida quan canvies de tauler.

A **Estació** o **Passe**, obri **☰ → Tu**, tria el teu nom i introduïx el PIN. Pots consultar
l’horari i canviar el PIN, l’idioma o el número de telèfon. Si al local fitxeu, també pots
fitxar l’entrada o consultar les hores. El teu idioma s’aplica dins de **Tu**. El tauler manté
el seu idioma. Toca **Fet** per a tornar al tauler. La finestra es tanca després de 30 segons
d’inactivitat. A **Pantalla del passe** no hi ha el menú **Tu**.

En una pantalla dedicada a la cuina, obri **☰** al final de la fila superior. Tria **Idioma**
o **Tema** per a canviar l’aspecte de la pantalla o toca **Ajuda** per a activar l’ajuda.
Veuràs un signe **?** a la primera targeta i allí on pugues triar **Columnes**. També en veuràs
un a **Canvis en les comandes** mentre hi haja canvis per a llegir i al costat d’**Estacions a càrrec meu**
al tauler **Estacions** quan pugues triar entre diverses disposicions. Al passe també n’hi ha
un al primer botó **A punt**. Toca un signe per a llegir una breu explicació d’aquella part de
la pantalla. Algunes explicacions enllacen amb esta guia. Amb l’ajuda activa, la resta de
la pantalla funciona com sempre.

Si a la pantalla de cuina hi ha un avís en lloc del tauler, **Ajuda** és l’interrogant dins
d’un cercle que hi ha al cantó.

Al cap de dos minuts sense tocar la pantalla, l’ajuda es desactiva i es tanca la pàgina de la guia
que hages obert des d’una explicació. Torna a tocar **Ajuda** per a desactivar-la abans. A la caixa,
les pantalles d’estació de preparació i de passe mostren els signes al tauler. L’ajuda es desactiva
quan es bloqueja la caixa.

## Els plats iguals compartixen fila {#identical-dishes}

Si arriben dos hamburgueses a l’estació i continuen sent iguals, tant a la pantalla de
l’estació com al passe veuràs una sola fila amb **2 × Hamburguesa**. Amb el botó de la fila
a l’estació pots començar o acabar les dos racions alhora. Els plats amb extres, notes
o fases diferents apareixen en files separades.

A **Plats iguals en un tiquet d’estació**, tria si vols imprimir una línia de 2 o dos línies
d’1. Això també s’aplica als tiquets de cancel·lació de **Tanca la taula**. A la llista
**També en esta comanda** i a les correccions com ara **ESPERA MODIFICADA**, els plats iguals
s’imprimixen junts. Els plats a pes sempre s’imprimixen d’un en un.

## Envia un plat després de les últimes comandes {#after-period}

Obri [Períodes](opening-hours.md#periods) per a fixar fins quan accepta comandes cada estació
en un període. A **Estacions de preparació**, obri **Rutes**, tria una cel·la i selecciona
**+ Una altra estació a certes hores**. A **La resta i després d’últimes comandes**, tria l’estació
que rebrà els plats fora dels períodes de la llista.

Si el període d’un plat sense enviar ja ha acabat durant la mateixa jornada, a la caixa veuràs
un senyal d’avís al costat del plat i un text com **La franja Dinar s’ha acabat**. Si l’estació
ja no accepta comandes, veuràs el seu nom, per exemple **Cuina: no admet més comandes**.

Quan envies una comanda de taula amb plats marcats, **Cuina tancada** els agrupa en una llista
que també inclou les begudes de la barra. Al taulell veuràs la mateixa llista en revisar la comanda.

A taula, respon la pregunta sobre al·lèrgies si apareix. Si la cuina o la barra hi estan d’acord,
tria **Envia igualment** i després **Envia**. **Trau estos 3** trau les tres racions de la
comanda. La resta queda sense enviar. Al taulell, la caixa torna a comprovar els plats que queden.
**Cancel·la** deixa la comanda tal com estava.

Si el servidor detecta el tancament abans que la caixa marque el plat, veuràs una altra finestra
amb el nom de l’estació, per exemple **Cuina ja no admet més comandes (hora límit: 14:45)**.
Al taulell també pots veure esta finestra quan cobres, envies o aparques una comanda.

- **Cancel·la** tanca la finestra sense canviar res.
- **Trau-lo**, o **Trau-los** si hi ha més d’un plat, trau els plats de la comanda.
- **Envia la resta** només apareix quan envies la Comanda nova d’una taula que també té plats
  que no necessiten confirmació. Envia estos plats i deixa els de la llista a la Comanda nova.
- **Cuina d’acord — envia-ho tot** continua amb tots els plats. Si aparques la comanda,
  el botó diu **Cuina d’acord — guarda**.

Si cal confirmar plats de diverses estacions, cadascuna té una capçalera i una llista pròpies
i el botó diu **Estacions d’acord — envia-ho tot**. Si cap estació prepara el plat, el veuràs
sota el seu període, per exemple **Ha acabat Dinar**.

Si aparques una comanda al taulell amb un plat guardat abans de l’hora límit, quan tramites
la comanda més tard també hauràs de confirmar el plat. **Cuina d’acord — envia** l’envia
i **No els envies** el deixa sense enviar. Si després de l’hora límit afiges un extra a un plat
aparcat, quan tramites la comanda també hauràs de confirmar l’extra, encara que l’estació ja
haja acceptat el plat.

Si afiges un extra a un plat enviat quan l’estació ja no accepta comandes, s’obri la mateixa
finestra. **Cuina d’acord — envia** afig l’extra i **No els afiges** deixa el plat com estava.

Si la caixa indica que l’estació d’algun plat ja no accepta comandes però no et mostra la llista,
revisa la comanda i trau-ne estos plats abans de tornar-la a enviar.

Si el plat també es ven durant el període actual, s’envia com sempre, sense cap marca.
Si vas afegir el plat en una jornada anterior i no l’has aparcat ni enviat mai, veuràs
**Ara no es ven** i no el podràs enviar. A taula, **Trau** el trau de la comanda i **Mantín**
l’hi deixa sense enviar. Al taulell, l’has de traure abans de cobrar.

Els plats enviats després de l’hora límit amb el vistiplau de l’estació porten una marca.
Al tiquet de l’estació, sobre el plat, hi diu `** DESPRÉS DE LES ÚLTIMES COMANDES — ACCEPTAT **`.
A la targeta de la pantalla de l’estació, sobre el plat, hi diu **Després de les últimes comandes — acordat**.
Si el plat s’envia sense preguntar a ningú, per exemple quan cobres un compte guardat del taulell
o trasllades un compte a una taula, la marca és `** DESPRÉS DE LES ÚLTIMES COMANDES **`
i **Després de les últimes comandes**. Al tiquet, una ratlla abans del plat següent sense marca
indica on s’acaben els plats marcats. Una capçalera de grup o d’estació també en marca el final.

Cada departament decidix si cal ser responsable o tindre el PIN d’un responsable per a enviar
estos plats. Al panell de gestió, obri la pestanya **Detalls** del departament i ves a **Ordre dels plats i estacions**
→ **PIN del responsable per a enviar després de l’última comanda**. Si està desactivat, qualsevol
persona que puga enviar plats ho confirma amb l’estació. Si està activat i qui envia els plats
no és responsable, després de tocar el botó de confirmació la caixa demana el PIN d’un responsable.

## Demana que preparen els plats des de la caixa {#request-cooking}

En un local nou a Espanya, per defecte s’envien de seguida les begudes, els plats per compartir,
els entrants i els cafés. Els principals i les postres queden en espera. Tria el torn de cada
producte i ordena els plats nous de la taula abans d’enviar-los. Al taulell, quan envies
la comanda, tots els plats es comencen a preparar alhora.

Demana que preparen els plats en espera des de la pantalla de la comanda de la taula. A les cues
de les estacions i al passe, els torns i els grups en espera no tenen el botó **Envia ara**.
A la cua de l’estació, els plats en espera tampoc tenen botó per a avançar. Al passe, si tots els
plats d’una targeta estan en espera, la veuràs a **En espera**, al peu de **Per enviar**,
o a la columna **En espera** si el passe la mostra. A la comanda de la taula veuràs **Al passe**
quan el plat o algun dels seus extres espere que el passe l’envie.

Quan en demanes la preparació, el plat pot avançar a l’estació fins que estiga a punt.
Si [l’estació espera el passe](kitchen-service.md#station-waits), el plat va a la columna
**Per enviar** del passe. Consulta [Treballa al passe](kitchen-service.md#pass-screen).
Mentre el servidor no tinga espai en el disc, el plat no pot avançar. L’estació mostra
**No s’ha guardat perquè el servidor no té espai en el disc. Avisa un responsable.**
i el plat es queda on era.

Abans de demanar que preparen els plats, confirma les instruccions a la finestra d’al·lèrgies
de la taula. A l’estació o al passe, llig la còpia que acompanya cada plat. Les pantalles
de les estacions no obrin l’editor d’al·lèrgies de la taula. A l’estació, confirma que has llegit
les correccions.

Quan arriba el moment d’enviar un torn en espera, a **Taules** en veuràs el nom, per exemple
**Envia ara: Principals**. Obri la comanda de la taula i toca **Envia ara** per a enviar el grup
a la cuina o **Ajorna 5 min** per a tornar-hi més tard. A **Ordre dels plats** del panell de gestió,
tria quant ha de trigar l’avís. Tria **En espera · avisa quan se servisquen els plats anteriors**
per a rebre el recordatori de seguida o **En espera · sense avís** per a desactivar-lo.

## Fes que una estació espere el passe {#station-waits}

Si vols que el passe decidisca quan es preparen els plats d’una estació, edita-la a
**Estacions de preparació** i activa **En espera al passe**. A la llista d’estacions veuràs
**Sí** a **En espera al passe** per a esta estació. Quan el cambrer en demana la preparació,
els plats de l’estació van a la columna **Per enviar** del passe i esperen a la pantalla de
l’estació fins que el passe els envia. Activar o desactivar l’opció només afecta els plats que
demanes preparar a partir d’aquell moment. Els que ja havies demanat es queden on són.
L’exportació de la configuració inclou esta opció.

Si mous un plat que espera el passe a una estació que no l’espera, o si s’hi trasllada perquè
l’estació tanca per hui, es comença a preparar de seguida i al tiquet hi diu **Ve de Brasa**.
Si va a una altra estació que espera el passe, continua esperant.

Un plat que no espera el passe es comença a preparar de seguida. Si al mateix grup hi ha plats
que esperen el passe o que el passe ja ha enviat i encara no s’han servit, al tiquet del plat
i a la targeta de la pantalla **Estació** de la caixa veuràs **Ix amb** i els noms de les
estacions d’aquells plats, per exemple **Ix amb Brasa i Pastisseria**. Servix-lo amb aquells
plats. Els tiquets anticipats **EN ESPERA** no porten este avís. El tiquet indica la situació
en el moment d’imprimir-lo i cada reimpressió la torna a comprovar.

Només pots enviar els plats des d’un passe si el dispositiu et permet tocar **Envia ara**.
Per als plats d’una estació en una zona de servici, fes les dos coses:

- A **Perfils de dispositiu**, tria **Passe** i inclou l’estació i la zona a les llistes.
  Activa **Marca les comandes com a preparades i envia els ordres de plat pendents del passe**.
  En una caixa, activa també **Marca els plats com a preparats**. Si el perfil de punt de venda
  indica un departament, inclou també la zona a **On dona servici**.
- A **Dispositius**, activa el dispositiu i tria este perfil. El dispositiu pren del perfil
  la pantalla, les estacions i les zones. Si la comanda del plat no té zona de servici, cal un
  passe que cobrisca totes les zones.

Pots guardar una estació que espera el passe encara que cap passe no la cobrisca. Fins que
la cobrisca algun passe, **Estacions de preparació** t’ho indica damunt de les pestanyes,
zona per zona. Per exemple, **Cap passe envia els plats de Brasa a Terrassa. Configuració del passe: Dispositius.**
Si hi ha més d’una zona al local i cap passe no cobrix l’estació enlloc, veuràs una sola línia:
**Cap passe cobrix Brasa en cap zona. Configuració del passe: Dispositius.** L’avís també
esmenta les estacions amb plats que ja esperen el passe sense que cap passe els puga enviar,
encara que l’estació ja no espere el passe. Es torna a comprovar cada minut i quan canvien
les estacions, les zones, els dispositius o els perfils.

## Elimina una estació de preparació {#delete-prep-station}

Tria **Elimina** al menú de la fila de l’estació. Obri cada canvi d’estació per a vore quins productes
i zones afecta. La llista només mostra les estacions habituals. Abans de confirmar, comprova
quins ajustos s’esborraran. Seguix els enllaços de **Motius pels quals no es pot eliminar**
per a canviar la ruta o el perfil de dispositiu. Acaba els plats que encara estiguen en espera
o en preparació i torna-ho a provar.

## Tria l’idioma dels tiquets de l’estació {#paper-language}

Per a canviar les capçaleres dels tiquets d’estació i dels resguards amb el número de recollida,
obri **Ajustos del local → Idiomes** i tria **Edita**. Canvia l’**Idioma principal** i llig
**En guardar** per a veure en quin idioma s’imprimiran els tiquets abans de guardar. Pots imprimir-los
en anglés, castellà, català, valencià, gallec i basc. Amb qualsevol altre idioma principal
s’imprimixen en anglés. Per a editar els noms dels plats, obri **Productes i cartes → Traduccions**.

El tiquet, la correcció o la reimpressió següent ja usa l’idioma que has guardat.
Les reimpressions mantenen els noms dels plats, les notes i les dades d’al·lèrgies originals,
amb les etiquetes dels avisos en l’idioma del tiquet. Per a repetir una impressió fallida
amb el text original, torna-la a enviar.

## Tria on van els plats sense ruta {#default-station}

A **Estacions de preparació**, obri **Rutes** i tria la cel·la de dalt a l’esquerra,
**Totes les categories, Totes les zones**. Tria on han d’anar els plats sense ruta i toca
**Guarda**. Si s’obri una revisió, comprova quins plats canvien d’estació i tria **Confirma**.
Per a eliminar l’estació predeterminada, primer tria’n una altra ací.

Els noms en negreta indiquen les estacions triades en aquella cel·la. Les cel·les més clares
seguixen un altre ajust. Obri una cel·la per a veure d’on ve la tria o per a triar-hi una altra estació.
Fes Ctrl+clic en una cel·la (Ordre+clic en un Mac) per a obrir-la en una pestanya nova.

A **Estacions**, tria una fila per a editar-ne els ajustos. Seguix un nom a **Es mostra a**
per a editar el dispositiu. Si l’estació no és la predeterminada, obri **Quan està tancada**.
A **Si es tanca per hui, envia els plats a**, tria quina estació s’oferirà primer o deixa
marcada l’opció **Pregunta cada vegada**.
