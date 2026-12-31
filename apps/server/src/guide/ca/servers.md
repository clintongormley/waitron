# Servidors

Obre l’adreça del servidor per entrar al tauler. Per obrir el punt de venda, afegeix-hi `/app/`.
Actualitza els marcadors del punt de venda i torna a crear la drecera de la pantalla d’inici des
de l’adreça nova. El navegador registrat conserva la identificació del dispositiu.

En un telèfon o una tauleta Android, pot ser que al principi no es trobi la pàgina. Quan Chrome et
demani permís per accedir als dispositius de la xarxa local, dona-l’hi. Una VPN com la de Google
pot impedir que s’obri `waitron.local`. Desactiva-la als dispositius que facis servir com a punt de venda.

## Quan obres el servidor de reserva {#spare}

Si veus **Aquest és el servidor de reserva del local**, obre el principal per accedir a les pantalles
i les dades del restaurant. Tria **Obre el servidor principal** si hi surt. El de reserva no accepta
vendes ni permet iniciar sessió al tauler.

La pàgina també indica si el servidor de reserva rep resposta del principal. Si ha deixat de
respondre, hi veuràs quant de temps fa i un enllaç a la [pàgina de canvi](servers.md#emergency).
Si el de reserva no pot contactar amb el principal, comprova els cables de xarxa de tots dos.
Sense aquesta connexió, el de reserva no podria prendre el relleu si fallés el principal.

## Afegeix un servidor de reserva {#adding-a-spare}

Si apagues un servidor de reserva ja incorporat, cada vegada que arrenqui el principal haurà
d’esperar que un administrador [li permeti prendre el relleu](servers.md#carry-on)
o [retiri el de reserva](servers.md#remove-a-spare).

Abans de començar, comprova dues coses al servidor principal.

- Cal una clau de còpia de seguretat per al servidor de reserva. Si no en tens, obre **Més** a **Còpies de seguretat**, entra a **Claus i comprovació** i tria **Canvia la clau de les còpies**.
- Desactiva la còpia en directe a **Còpies de seguretat**. El local només envia els canvis a una destinació alhora i el servidor de reserva ocuparà aquest lloc. Si vols afegir-lo, obre la pàgina **Còpia en directe** i tria **Desactiva**. La ubicació de la còpia de seguretat deixarà de rebre els canvis. En aquesta versió no els podrà tornar a rebre mentre hi hagi el servidor de reserva.

També et cal un dispositiu amb la sessió iniciada al servidor principal amb un compte que pugui
obrir **Sistema → Servidors**.

El servidor nou necessita la mateixa versió de Waitron que el principal, o una de més recent.

Connecta el servidor nou a la xarxa del local i encén-lo. No li cal internet.
Com que `waitron.local` obre el principal, obre l’URL amb l’adreça IP que veus a la pantalla
del servidor nou, per exemple `http://192.168.1.20/setup/trust`. No cal instal·lar-ne el certificat.
Accepta l’avís del navegador, tria **Uneix-te o recupera** a la primera pantalla
i després **Afegeix un servidor de reserva**. Si tries **Continua amb la configuració**, la pantalla
**Configura aquest servidor** t’avisa si detecta un altre servidor Waitron amb un restaurant
a la xarxa. La primera opció, **Uneix-te com a servidor de reserva**, obre la mateixa pàgina.

Escriu l’adreça del principal amb el nom, `https://waitron.local`, i tria **Uneix-te**.
No s’accepta una adreça IP com `https://192.168.1.10`. El servidor nou mostra un codi de sis
xifres i un enllaç a la pàgina Servidors del principal.

Obre **Sistema → Servidors** al principal amb l’enllaç i tria **Comprova** al costat de la
sol·licitud. Si els codis coincideixen, tria **Uneix-te** al nou i **Afegeix com a servidor de reserva**
al principal, en qualsevol ordre. Si són diferents, tria **No**.

Si el nou indica que la llista del principal és plena, obre **Sistema → Servidors** al principal
i inicia sessió. En un servidor ja retirat, tria **Treu de la llista**. Si no n’hi ha cap,
tria **Treu del local** en un que ja no facis servir i després **Treu de la llista**.
Al nou, tria **Torna a començar** per obtenir un altre codi.

Deixa oberta la pàgina d’incorporació. El servidor nou rep la primera còpia per la xarxa del local
i es reinicia com a servidor de reserva. La pàgina et demana que n’imprimeixis el
[codi QR](servers.md#switch-label) i l’enganxis al servidor.

Si hi diu **El servidor principal ha retirat aquest servidor**, obre **Sistema → Servidors** al
principal i inicia sessió. Si la fila encara diu **Retirat**, tria **Treu de la llista**.
Al nou, tria **Torna a començar** i confirma-ho. Quan es reiniciï, obre la configuració inicial
i demana un altre codi.

Si hi diu **Aquest servidor no es pot incorporar**, apaga el servidor nou. Al principal, obre
**Sistema → Servidors**, tria **Treu del local** a la fila del servidor nou i marca les dues
declaracions. Després tria **Treu de la llista**. [Instal·la Waitron](another-box.md#install) una altra vegada
al servidor nou i segueix aquest apartat des del principi.

A **Sistema → Servidors** del principal, busca les files **Servidor principal** i **Servidor de reserva**.
A la de reserva, comprova el retard en segons i **Última còpia rebuda**. Mantén tots dos encesos.
Si la còpia porta més d’un minut de retard o continua apareixent **El servidor no pot saber quan es va fer la còpia**,
comprova la connexió del servidor de reserva a la xarxa del restaurant. Si hi diu
**S’està reconstruint la còpia**, deixa tots dos encesos mentre es restaura.

Abans del canvi s’actualitza la còpia del servidor de reserva. Revisa la còpia que t’ofereix
la pàgina de traspàs abans de fer el canvi. La campana i **Estat del servidor** t’avisen si
s’endarrereix l’enviament o l’aplicació dels canvis o si fa dos minuts que no es pot contactar
amb el servidor de reserva.

Si després d’una interrupció veus **Restableix aquest servidor**, obre aquesta opció i busca
l’adreça indicada a **Servidors** del principal. A la fila corresponent, fes servir **Treu del local**
i **Treu de la llista** tal com indica la pàgina de restabliment.

## Imprimeix un codi QR per a cada servidor {#switch-label}

El servidor d’un restaurant nou mostra el codi QR a **Configuració completada** i el de reserva,
a la seva pàgina. Tria **Imprimeix el codi QR** i enganxa’l al servidor corresponent.
Per tornar-lo a imprimir, obre **Sistema → Servidors** al principal i, al menú de la fila,
tria **Imprimeix el codi QR** i després **Imprimeix**. Si falla el principal, escaneja el codi
del de reserva des de qualsevol punt de venda o telèfon de la xarxa del local per obrir la
[pàgina de canvi](servers.md#emergency).

## Retira un servidor de reserva {#remove-a-spare}

Al principal, obre **Sistema → Servidors** i tria **Treu del local** al menú de la fila del servidor
de reserva. Si ja s’ha incorporat, apaga’l primer i comprova que ningú no estigui restaurant el
local des d’una còpia ni traslladant-lo a un altre servidor. Marca les dues declaracions.
El principal ja no l’esperarà quan arrenqui. Ara pots desar la ubicació de la còpia de seguretat
o afegir una altra reserva. Per reutilitzar el servidor retirat, restableix-lo des d’un terminal
i afegeix-lo com a reserva nova. Si és el principal anterior, esborra’l des de la seva fila
([més informació](servers.md#old-box-returns)).

Si la llista no es torna a carregar després de **Treu del local** o **Treu de la llista**,
tria **Torna-ho a provar** per veure-la actualitzada abans de fer cap altre canvi.

## Inicia en mode segur {#safe-mode}

Si el servidor principal falla diverses vegades en arrencar, obre l’adreça segura del servidor.
Si hi apareix **Inicia en mode segur**, tria aquesta opció, introdueix el correu i la contrasenya d’un administrador o la clau mestra i confirma.

Pots continuar prenent comandes, enviar-les a la cuina, imprimir i cobrar en efectiu. Per cobrar
amb targeta, fes servir un datàfon independent. Les reserves es conserven, però no es veuen.
Es desactiven les comandes en línia i els serveis de Waitron Cloud, incloses les còpies de
seguretat i els correus.

Si el Tauler indica **Desactivat en mode segur**, deixa els ajustos com estan. Pots continuar enviant correus amb el teu servidor de correu.

Mentre les reserves estiguin desactivades, no pots descomptar el senyal d’una reserva del compte. El pots retornar després a **Reserves**.
Si només deses còpies de seguretat a Waitron Cloud, les versions noves no s’instal·len automàticament mentre Cloud estigui desactivat.

El mode segur continua actiu encara que reiniciïs el servidor. Quan puguis interrompre el servei, prem **Tria què vols activar** al Tauler. Si t’ho demana, inicia la sessió com a administrador. Activa una o més opcions. En activar les comandes en línia també s’activa Waitron Cloud.

Prem **Activa i reinicia**. Cap caixa no pot vendre mentre es reinicia Waitron. Si no s’inicia, Waitron ho torna a provar amb els ajustos anteriors. L’avís indica què continua desactivat. El mode segur s’acaba quan no queda res per activar.

## Restableix un servidor de demostració o de preparació {#reset-this-box}

Obre **Servidors** a l’adreça pròpia del servidor. Al menú de la fila **Aquest servidor**,
tria **Restableix aquest servidor**. Et cal el permís **Gestiona els servidors**.
Si encara tens un servidor de reserva, [retira’l](servers.md#remove-a-spare).

Si el servidor independent no arrenca i la pàgina de recuperació ofereix **Restableix aquest servidor**, pots triar aquesta opció sense iniciar sessió.

Si vols reutilitzar la configuració d’un servidor de preparació,
[exporta-la](backups.md#configuration-export) abans i desa el fitxer on puguis accedir-hi després.
El restabliment esborra les dades del local, les còpies locals i la connexió amb Waitron Cloud.

Per obrir el restaurant de debò amb la configuració amb què has practicat, segueix [Passa a vendes reals](going-live.md).

Escriu la paraula indicada, tria **Restableix aquest servidor** i torna a iniciar sessió si t’ho
demana. Es conserva el certificat. Espera que s’obri la
configuració inicial i tria com vols configurar el servidor.

## Si falla el servidor principal, comença aquí {#emergency}

Si no tens servidor de reserva i el servidor no arrenca, obre’n l’adreça HTTPS en un altre dispositiu. Si veus **Desa una còpia de seguretat**, tria aquesta opció i introdueix la clau mestra. Deixa la pàgina oberta i comprova el fitxer a Baixades. Abans de restaurar-lo amb la clau mestra, apaga el servidor anterior i deixa’l apagat. El fitxer no inclourà les vendes posteriors. Si la pàgina avisa que un altre servidor no pot arrencar amb aquesta còpia, fes servir una còpia anterior.

Fes servir un servidor de reserva que ja s’hagi incorporat al local. Apaga el principal antic
i deixa’l apagat. Dos servidors principals en marxa podrien cobrar i enviar registres a Hisenda
per separat. El canvi és irreversible.

Si la pantalla del punt de venda es torna vermella, deixa-la oberta. Quan el principal torni
a respondre, podràs continuar amb la cistella. Si respon el de reserva, tria
**Canvia al servidor de reserva**. Inicia-hi sessió amb el permís **Gestiona els servidors**
per prendre el relleu. Quan fa prop de mig minut que el principal no respon, si tornes a carregar
l’adreça habitual del local al punt de venda, al telèfon o al tauler, també arribes aquí.
Pot passar durant una actualització si el principal triga més d’uns 20 segons a reiniciar-se.
Si no volies fer el canvi, espera que torni i torna a carregar la pàgina.

Des d’un altre dispositiu, obre l’adreça HTTPS del servidor de reserva acabada en
`/handover/emergency`, com ara `https://spare.example/handover/emergency`, o escaneja’n el
[codi QR](servers.md#switch-label).

La pàgina comprova si el principal respon al dispositiu. Si veus **El servidor principal respon**,
tria **Torna a Punt de venda** (**Torna enrere** si no venies del punt de venda) i continua.
Si encara cal traslladar el local, obre **Encara necessito traslladar el local a aquest servidor**
i segueix l’enllaç a Servidors del principal per [fer el traspàs](servers.md#hand-over).
Si el principal està avariat, apaga’l i tria **Torna-ho a comprovar**.

Si no respon, la pàgina explica què implica el canvi i, si el servidor de reserva ho sap,
quant fa que no respon. Comprova l’alimentació i el cable de xarxa del principal. Si torna a
funcionar, continua fent-lo servir. Fins que triïs **Passa a aquest servidor**, pots sortir sense
canviar amb **Torna a Punt de venda** (**Torna enrere** si no venies del punt de venda).

Tria **Inicia el canvi**, escriu l’adreça electrònica d’un administrador i tria **Continua**,
o selecciona una clau d’accés desada al camp del correu. Si has escrit l’adreça, tria
**Fes servir la clau d’accés** o escriu la contrasenya i el codi d’autenticació vigent,
si en tens, i tria **Inicia sessió amb contrasenya**. Escriu-la amb cura. Si t’equivoques,
el servidor de reserva es reinicia i actualitza la còpia abans que puguis tornar-ho a provar.

A **S’està preparant el local**, el servidor de reserva aplica els canvis que ja ha rebut
del principal i comprova la còpia. Deixa la pàgina oberta encara que es reiniciï.
Si triga més d’un minut o no pot acabar, **Fes servir la còpia del servidor de reserva**
t’ofereix la que ja tenia, normalment la del dia de la incorporació, sense cap canvi posterior.
Un cop comprovada, llegeix **Última venda o comanda de la còpia** en el fus horari del local.
Pot faltar tot el que hagis fet després. Tria **Avança**.

Si la preparació automàtica falla, pots fer servir una còpia de seguretat xifrada.
A **S’està preparant el local**, tria **Fes servir un fitxer de còpia de seguretat**.
Connecta la memòria USB o el disc al servidor de reserva i prem **Torna a cercar**. Tria el fitxer a
**Fitxer de còpia de seguretat** i prem **Fes servir aquesta còpia**. Si la clau del servidor no
l’obre, la pàgina indica la data de la clau mestra necessària. Escriu-la o tria el paquet de
recuperació corresponent i torna a prémer **Fes servir aquesta còpia**, o tria
**Tria un altre fitxer**. Deixa la pàgina oberta durant el reinici. Revisa
**Còpia de seguretat seleccionada** i l’última venda o comanda abans de triar **Avança**. La còpia
ha de ser posterior a la incorporació del servidor de reserva al principal actual.

Si la pàgina indica «El disc d’aquest servidor és ple», o si no es pot copiar o obrir el fitxer pels
límits de mida i espai lliure, allibera espai al servidor de reserva abans de tornar-lo a triar.

A **Preparat per al canvi**, marca les tres declaracions i escriu el motiu. Tria
**Passa a aquest servidor**. A **S’està passant a aquest servidor**, el servidor comprova l’hora
i obre el local automàticament. Deixa la pàgina oberta durant el reinici. Només si no pot
comprovar l’hora per internet veuràs **Comprova l’hora** amb l’hora del servidor i la del dispositiu.
Si totes dues són correctes, tria **Confirma l’hora**. Si només ho és la del dispositiu, tria
**El teu dispositiu té l’hora correcta**. Si tampoc ho és, corregeix-la i tria **Torna-ho a comprovar**.

Només cal escriure la contrasenya i el codi una vegada. Si el codi caduca, introdueix el nou
quan t’ho demani i repeteix el pas. Si fas servir una clau d’accés, te la demanarà quan triïs
un pas que la necessiti, normalment una vegada. Només la tornarà a demanar si trigues 15 minuts
a triar un pas. Si diu que cal comprovar la sessió amb clau d’accés, torna a triar el pas.
Després de **Passa a aquest servidor**, tria **Torna-ho a provar** o fes servir la contrasenya.
Es conserven el motiu i les declaracions.

Si la còpia canvia abans del canvi, tornaràs a **S’està preparant el local**. Revisa l’última venda
o comanda, tria **Avança** i torna a marcar les tres declaracions. Si la comprovació falla quan
tries **Passa a aquest servidor**, tornaràs al mateix lloc. Tria **Torna-ho a provar** o
**Fes servir un fitxer de còpia de seguretat**.

Un cop triat **Passa a aquest servidor**, pots tornar a carregar la pàgina o obrir l’adreça en
un altre dispositiu per reprendre el canvi. Inicia sessió i tria **Torna-ho a provar**.
Un traspàs programat pendent té la seva pàgina de progrés. Si no es pot verificar que la còpia
correspon al canvi desat, atura’t i conserva intactes les dades de tots dos servidors.

Quan s’obri el local, **Aquest servidor ja gestiona el local** t’avisa que no restableixis el
principal antic. Pot tenir dades que falten aquí. Quan el tornis a encendre, enviarà els registres
de facturació i les hores treballades al nou i deixarà de gestionar el local. Després, al tauler
del nou, obre Servidors i tria [**Esborra i treu del local**](servers.md#old-box-returns) a la fila
de l’antic. Abans de cobrar un compte obert a la còpia, el punt de venda pregunta
[**La taula ja ha pagat?**](table-service.md#copied-bill).

Si tens allotjament d’emergència, la pantalla vermella també ofereix **Inicia el local al núvol**,
fins i tot sense servidor de reserva. Ho veuen tot el personal i qui encara no ha iniciat sessió.
[Comprova què et cal](servers.md#cloud-emergency) abans d’obrir-lo.

## Conserva les dades del servidor avariat {#old-box-returns}

Quan arrenqui el nou principal, treballa-hi i conserva l’antic amb les dades. Es poden recuperar
els registres de facturació amb la informació dels pagaments i les hores treballades. No es
repeteixen comandes, moviments d’estoc, impressions ni obertures de calaix. No esborris l’antic
mentre en necessitis les dades.

Encén l’antic i deixa’l connectat. Retorna automàticament els registres de facturació i les
hores treballades. També envia els registres d’altres principals anteriors que falten al nou.
Fins que hi arribin els seus, a **Sistema → Servidors** del nou hi diu **S’està esperant que el servidor principal anterior retorni els seus registres de facturació i les hores treballades**.
Mentrestant no pots tornar a traspassar el local ni retirar l’antic. Si a la pàgina de l’antic
encara hi diu que envia dades quan el nou ja no espera, deixa’l encès.

Les vendes i els pagaments que retorna l’antic compten a **Vendes i cobraments** el dia que arriben, perquè
els totals d’un dia ja no canvien un cop escrit l’informe. Si l’antic va vendre 123,45 € el dia 23 i els retorna el 24, l’informe
del 24 inclou aquests 123,45 € i ho indica sota els diners rebuts i sota **Total brut**. L’efectiu que
mostra el 24 inclou llavors diners que van entrar en un calaix, o van anar al banc, el 23. No esperis
trobar-los al calaix el 24. Cada factura conserva la seva data, i la declaració de l’IVA la compta en
el període en què es va emetre.

Si vas afegir algú a l’antic després de la còpia, en recuperaràs el compte desactivat, amb les
hores però sense adreça electrònica. A **Edita…**, afegeix-hi el nom, els cognoms i l’adreça.
[Reactiva el compte](staff.md#account-access) sense crear-ne un altre. Si ja n’has creat un altre,
deixa desactivat el recuperat. Waitron no permet reactivar-lo si un altre compte té el mateix nom.
L’exportació de la jornada mostra les hores dels dos comptes amb aquest nom.

Si algú va fitxar l’entrada o la sortida als dos servidors durant el canvi, revisa les hores
d’aquell dia i [corregeix-les](staff.md#hours).

Si l’antic no tornarà mai amb les dades, tria **No tornarà** al menú de la fila.

Mentre esperes els registres i les hores, o després de triar **No tornarà**, també pots triar
**Esborra i treu del local**. El diàleg t’avisa que encara no ha tornat tot. Abans d’esborrar-se,
l’antic fa un últim intent d’enviament. Després aparta les bases de dades i deixa de fer-les
servir, però les conserva. Abans de confirmar, marca que has descarregat les dades o que acceptes
aquest resultat. També pots fer servir **Descarrega les dades del servidor principal anterior**
al peu del diàleg.

Quan ja hagin tornat els registres i les hores, **Esborra i treu del local** no demana marcar
cap casella. El diàleg t’avisa que a l’antic hi pot haver dades que falten al nou i mostra
l’adreça si consta a la fila. Obre-la i [descarrega les dades](servers.md#handed-over) abans
de confirmar. Quan comenci l’esborrament ja no podràs descarregar-les. També pots triar
**Descarrega les dades del servidor principal anterior** perquè el nou les obtingui de l’antic.
Si no hi pot contactar, fes servir la pàgina de l’antic. Si hi veus **ATENCIÓ**, els registres
recuperats només són al nou fins que facis una còpia de seguretat.

Quan confirmis, la fila indicarà que has demanat l’esborrament. Quan l’antic estigui encès i
pugui contactar amb el nou, s’esborrarà, desapareixerà de la llista i tornarà a la primera pantalla
de configuració. Des d’allà, [torna’l a afegir com a reserva](servers.md#adding-a-spare).
Compara el codi amb el del principal. Si ja l’has esborrat a mà, tria **Treu del local**.
Si substitueixes el principal abans que s’esborri l’antic, l’ordre no hi arribarà. Tria
**Treu del local** al nou principal i esborra l’antic des d’un terminal.

**Treu del local** i **Treu de la llista** no cancel·len un esborrament que ja has demanat. Un cop retirat el servidor anterior, el servidor principal ja no n’accepta els registres, ni tan sols en l’últim intent abans de l’esborrament. Si el servidor retirat no ha rebut la confirmació del lliurament dels registres i l’esborrament l’exigia, restableix-lo des d’un terminal. Si encara consta com a retirat, tria **Treu de la llista**.

Si no has demanat l’esborrament, pots retirar l’antic sense esborrar-lo. Tria **Treu del local** al menú de la fila.

Tant si has demanat l’esborrament com si no, si el servidor antic encara no ha retornat els registres i les hores, marca que ja l’has esborrat o que no
el tornaràs a encendre. Si torna, esborra’l des d’un terminal. No hi triïs mai
**Pren el relleu com a servidor principal**.

## Traspassa el local a un servidor de reserva {#hand-over}

Fes-ho només amb un servidor de reserva que ja s’hagi incorporat al local.

Al principal, obre **Sistema → Servidors** i tria **Traspassa el local** al menú de la fila
del servidor de reserva. Llegeix l’explicació. Tria **Atura** per continuar aquí o
**Traspassa el local** per aturar les vendes aquí i transferir l’última còpia.
Si t’ho demana, [confirma l’inici de sessió](staff.md#account-access). Una confirmació recent
encara serveix. Si vas fer servir un codi de recuperació, et cal el codi d’autenticació vigent.
Per iniciar sessió al servidor de reserva necessites un compte amb contrasenya, la contrasenya
i el codi d’autenticació vigent si en tens. Una clau d’accés no serveix per a aquest pas.

Si falta espai al servidor de reserva, tria **Atura**, allibera-hi espai i torna a fer el
traspàs. El principal continua venent. Si falta una clau de xifratge o és diferent, tria
**Atura** i torna a incorporar el servidor de reserva abans del traspàs.

Abans d’aturar les vendes, el principal comprova les dades del local. Si rebutja el traspàs,
tria **Atura** i continua venent aquí. Conserva el servidor i les dades. Pots tornar-ho a provar
més tard. Si el rebutja de nou, mantén el local aquí. Si és urgent, segueix el
[procediment d’emergència](servers.md#emergency) amb una còpia de seguretat que funcioni.

Mantén tots dos connectats. La pàgina de traspàs s’obre al servidor de reserva i mostra el progrés.
Quan la còpia estigui a punt, introdueix les dades del mateix administrador i tria
**Continua a la comprovació de l’hora**. Marca que les dades són correctes i tria **Avança**.
Espera mentre la pàgina compara els rellotges.

Si el servidor de reserva no pot comprovar l’hora per internet, primer veuràs la seva hora i la
del dispositiu en el fus horari del local. Comprova-les i tria **Confirma l’hora**.
Si són diferents, la pàgina et pregunta quina és correcta. **Aquest dispositiu** posa el servidor
de reserva a l’hora del dispositiu i el traspàs continua. Si tries **El servidor** o indiques
que totes dues són incorrectes, corregeix l’hora del dispositiu i torna a connectar-t’hi.
Tria **Continua** per obrir el local al servidor de reserva.

El codi d’autenticació dura menys d’un minut. Si caduca abans que la pàgina el faci servir,
et demanarà que revisis la contrasenya i el codi. Escriu el codi nou i tria **Torna-ho a provar**.
Abans de triar **Avança**, pots editar les dades per tornar a l’inici de sessió.
Si el servidor s’està reiniciant, deixa la pàgina oberta fins que vegis **Continua en aquest servidor**.
La còpia transferida conserva els pagaments ja registrats.

Si es perd una resposta a Servidors, deixa el diàleg obert i tria **Consulta el progrés del traspàs**.
Al de reserva pots tornar a carregar la pàgina de traspàs per veure el progrés. No iniciïs cap
altre traspàs. El missatge d’espera descriu l’últim intent. Deixa els dos servidors connectats
mentre ho tornen a provar. Si la comprovació de la còpia continua fallant, consulta
[com passar a un servidor de reserva](servers.md#emergency).

## Després del traspàs {#after-hand-over}

Fes servir l’adreça del nou servidor. Si la pàgina de l’antic ofereix un enllaç de progrés, segueix
l’enllaç per reprendre el traspàs al de reserva. Mantén l’antic encès, connectat i amb les dades.
Retorna automàticament els registres de facturació i les hores treballades. Fins que arribin
al nou no pots tornar a traspassar el local ([més informació](servers.md#old-box-returns)).

Deixa oberta la pantalla del punt de venda. Es connectarà al principal quan accepti vendes.

## Quan un servidor ja no gestiona el local {#handed-over}

Si en obrir l’adreça del servidor, el punt de venda o el tauler veus que aquest servidor ja no
gestiona el local, ja no accepta vendes ni envia registres a Hisenda. Si apareix l’enllaç per
obrir el tauler del nou principal, segueix-lo.

Si cal que facis alguna cosa, la pàgina t’ho indica. Si hi ha un [traspàs](servers.md#hand-over)
pendent, tria l’enllaç de progrés quan aparegui per acabar-lo al servidor de reserva.

Deixa el servidor encès mentre retorna els registres de facturació i les hores treballades al
principal. El principal continua enviant registres a Hisenda.

Abans que el principal esborri aquest servidor, descarrega’n les dades. A l’apartat de descàrrega,
escriu l’adreça electrònica i la contrasenya d’un administrador o d’un compte amb **Gestiona els servidors**
que fossin vigents quan aquest servidor gestionava el local. Afegeix el codi d’autenticació si el
compte en fa servir i tria **Descarrega**. També pots iniciar sessió amb una clau d’accés que
el compte ja tingués llavors. El fitxer es descarrega de seguida. Aquí no pots entrar amb Google.

La pestanya de factures mostra els registres de facturació. La primera línia indica si hi són
tots o només els que faltaven al principal. Després d’un [canvi d’emergència](servers.md#emergency)
també hi trobaràs les comandes, els pagaments i l’efectiu, les hores treballades i l’activitat.
La primera línia de cada pestanya indica què inclou. Normalment comença poc abans de l’última
venda o comanda de la còpia amb què va arrencar el nou principal.

Quan algú tria **Esborra i treu del local** al principal, aquest servidor s’esborra.
La pàgina t’ho indica i aviat torna a la configuració inicial per
[incorporar-se de nou com a reserva](servers.md#adding-a-spare). L’esborrament elimina les dades
del local, incloses les línies de venda i les còpies locals, que no es retornen. Conserva-les
si et calen. Si es va demanar l’esborrament abans de completar el retorn o al principal li falten
registres o hores d’aquest servidor, aquest aparta les bases de dades i les conserva.

Si un registre de facturació entra en conflicte amb un del principal i atura el retorn,
continua amb el principal i conserva les dades de l’antic si et calen. El retorn queda sense
confirmar. Després de descarregar les dades encara pots triar **Esborra i treu del local**
al principal. L’antic apartarà les bases de dades, inclosos els registres que no ha pogut retornar.

Si la pàgina diu que el principal no ha pogut desar algunes hores treballades, els registres
de facturació ja hi han arribat. Descarrega les dades abans que ningú triï **Esborra i treu del local**.
Després d’un canvi d’emergència, la pestanya d’hores treballades inclou les hores d’aquest
servidor a partir del moment indicat a la primera línia, si hi consta. Reiniciar-lo no ho resol.
Quan s’esborri, apartarà les bases de dades i també hi conservarà les hores anteriors.

Després d’un traspàs d’emergència, si els servidors discrepen sobre un pagament de la mateixa factura i el retorn pot acabar, el servidor nou conserva les seves xifres. A **Intervals del traspàs**, obre **Diferències de pagament** per comparar els registres o descarregar el full de càlcul. Si el servidor anterior encara estava retornant part d’aquest pagament, els imports apareixen a **Avisos**. Si tots dos servidors han demanat obrir el calaix per la mateixa devolució en efectiu, veuràs els dos apunts, però la devolució compta una sola vegada.

L’avís **Diners que no consten en aquest servidor** enumera el que el servidor anterior va cobrar o retornar. Si s’ha emès un tiquet, revisa el tiquet i les devolucions. Compta només el que el client ha pagat del compte, sense incloure les propines. No tornis a registrar ni a cobrar aquest import, encara que aquest servidor el mostri com a pendent de pagament. Si un pagament no té tiquet i la seva comanda és oberta en aquest servidor, registra’l a **Cobra** amb **Efectiu** o **Un altre datàfon**, sense tornar a cobrar al client. Indica la propina com a propina. Si el servidor anterior també va retornar part d’aquell pagament, registra només el que queda. Les devolucions que la llista dona per fetes ja estan completes. No triïs **Fes una devolució** per a aquestes, perquè el client rebria els diners dues vegades. Si aquest servidor ja tenia el pagament, el seu compte continua comptant com a pagats els diners retornats. La comprovació de pagaments de la nit següent ho corregeix si el pagament no té tiquet i la devolució es va fer a través de SumUp. Si pots obrir **Comandes** i una comanda no té botó, no és en aquest servidor.

Si la llista diu **No se sap si es va completar**, busca aquell cobrament o aquella devolució al compte del teu proveïdor de targetes, per l’hora i l’import. Si es va cobrar, tracta’l com els altres de la llista. Si no, el client no ha pagat aquest import. Si la devolució es va fer, no la repeteixis. Si no, el client no ha rebut aquests diners.

Un cop confirmat l’esborrament, la comparació conserva només les dades de l’informe, sense referències del proveïdor ni les dades originals signades pel servidor anterior. Si el servidor principal no pot confirmar el retorn, l’enviament automàtic s’atura. Pots descarregar les dades al servidor aturat.

Si hi ha una diferència d’hora, comprova els dos rellotges i deixa tots dos servidors en marxa
mentre es torna a intentar el retorn. No esborris l’antic.

La pàgina fa servir la llengua que prefereix el navegador entre l’anglès, el castellà, el català i el valencià, amb l’anglès com a opció de reserva.

## Comprova els intervals del traspàs {#reconciliation}

Després d’un canvi d’emergència, obre **Intervals del traspàs** a **Sistema** per revisar el període
del qual pot faltar activitat. Et cal permís per veure informes. Hi trobaràs el principal anterior
i el nou, l’hora de l’última venda o comanda de la còpia, les hores de declaració i activació
i el motiu del canvi. Totes les hores són les del local. Si l’hora és desconeguda, la còpia
no contenia cap venda ni comanda amb data. Encara hi poden faltar diners.

Els informes de vendes, arqueig, categories i IVA mostren un avís de traspàs amb un enllaç
a la llista. Revisa les dates abans de decidir si les xifres cobreixen el període que necessites.
Actualitza l’estat del traspàs per tornar-ho a comprovar. L’avís es manté després de rebre l’inventari.

Actualitza els intervals per comprovar la recepció de l’inventari. Si està confirmada, el nou
servidor ha comptabilitzat tots els lots anunciats per l’antic. Això no confirma l’activitat
ni els imports que falten, ni reconstrueix els arquejos. Si falta la confirmació, cal completar
el retorn. Si l’antic ha deixat d’enviar dades, reinicia’l mentre encara té l’accés restringit
perquè les torni a enviar. Si diu que el principal no ha pogut desar algunes hores, reiniciar-lo
no serveix. [Descarrega’n les dades](servers.md#handed-over).

Sota els intervals, **Factures retornades** mostra cada factura rebuda amb el servidor d’origen,
la instal·lació que la va generar, la data d’emissió original i els imports registrats.
Al costat del codi de tipus hi ha la descripció. Les rectificacions i les factures anul·lades
apareixen per separat. **No consta** indica que falta l’import al registre. Cerca les factures,
ordena-les per **Primera recepció** i fes servir els botons de pàgina per veure’n més.
**Actualitza les factures** torna a la primera pàgina.

El seguiment comença amb aquesta funció. No s’hi afegeixen les factures que ja eren a la còpia.
Una llista buida no descarta retorns anteriors. Per trobar un compte facturat als dos servidors,
consulta els comptes anteriors al canvi o la restauració, més avall.

Hi veuràs com ha acabat cada compte que estava obert o imprès a la còpia inicial.
Si encara falta la resposta a [**La taula ja ha pagat?**](table-service.md#copied-bill),
respon al punt de venda des de la taula o des del Taulell. Si hi ha dues factures, l’antic va cobrar el compte
i el nou també en va emetre una factura. Si els clients van pagar als dos servidors,
[retorna el pagament del nou](table-service.md#give-money-back).
Si pots exportar informes, descarrega el full de càlcul amb la mateixa llista per a la gestoria.

Respon per les [comandes en línia per recollir](table-service.md#copied-collection) a **Comptes**.

L’avís dels informes també indica si hi ha factures retornades registrades, independentment
de les dates triades. Segueix **Comprova els intervals del traspàs** i, a sota, revisa les dates
d’emissió originals a **Factures retornades**. Fes servir les xifres de cada informe sense
sumar-hi els imports de la llista.

## Aquest servidor no pot connectar amb el servidor de reserva {#waiting}

Si en arrencar el servidor principal no pot contactar amb el servidor de reserva, espera perquè l’altre podria haver pres el relleu. Mentre espera, no accepta vendes ni envia registres a Hisenda.

Si **L’altre servidor ha respost** mostra una adreça i una descàrrega sense el formulari per prendre el relleu, aquest servidor no pot confirmar quin és el principal. Pots desar les seves dades, però no pot prendre el relleu mentre l’altre respongui.

Si veus **Un altre servidor principal continua actiu**, compara l’hora de l’última venda amb les vendes dels terminals. Si vols fer servir aquest servidor, apaga l’altre o desconnecta’l de la xarxa. Quan l’altre deixi de respondre, si aquest servidor ja l’havia substituït, començarà a acceptar vendes automàticament. Si no, apareixerà el formulari per prendre el relleu.

## Comprovació del servidor principal {#waiting-for-bucket}

Després d’un tall de llum o una fallada, el servidor principal pot mostrar **Comprovació del servidor principal** durant un minut com a màxim. Consulta la ubicació de la còpia de seguretat i, si és un restaurant real connectat, també Waitron Cloud per saber si un altre servidor l’ha substituït. Si alguna resposta ho confirma, el servidor es manté aturat i ho indica. Si falta alguna resposta vàlida, s’engega passat el minut i avisa els responsables per correu. Si ja has traslladat el servei, fes servir el servidor nou i deixa apagat l’anterior.

## Pren el relleu com a servidor principal {#carry-on}

Si saps que l’altre servidor està apagat, aquest servidor pot prendre el relleu. Obre l’adreça `https://`
d’aquest servidor. A **Pren el relleu com a servidor principal**, inicia sessió com a administrador
i marca les dues declaracions. El servidor continua consultant l’altre. Si comprova que l’altre ha pres el relleu, deixa de vendre. Si l’altre és una reserva que ja no et cal, quan el principal
estigui en marxa [retira-la](servers.md#remove-a-spare) perquè no l’esperi cada vegada.

Abans d’esborrar el servidor que no faràs servir, descarrega’n les dades per conservar les vendes. Mantén-lo apagat fins que l’esborris.

Si l’altre servidor respon, aquest continua aturat. Si el servidor de reserva falla després d’un [canvi d’emergència](servers.md#emergency), apaga’l i torna a obrir la pàgina del servidor anterior. Quan aparegui el formulari, pots tornar a intentar prendre el relleu. Un traspàs planificat ja acabat és definitiu.

Sota el formulari també pots descarregar les dades igual que en
[un servidor que ja no gestiona el local](servers.md#handed-over).

Si la còpia confirma que un altre servidor ha pres el relleu, aquest no pot fer-ho.
Si l’altre servidor funciona, prem **Obre l’altre servidor**. Si ha fallat i està apagat, tria **Recupera una còpia de seguretat** si apareix. Torna a iniciar sessió i tingues a mà la clau mestra. Si la confirmació arriba després que aquest servidor prengui el relleu, aquest deixa
d’acceptar vendes. Fes servir el principal nou. Els servidors antics poden compartir adreça.
Comprova quin has obert.

Mantén el servidor encès amb les dades mentre retorna els registres. Encara pots restablir-lo
des d’un terminal, però això esborra les dades del local encara que el retorn s’hagi aturat
o no hagi acabat.

Quan un servidor passi a ser el principal, obre la pàgina **Còpia programada** a **Còpies de seguretat** i comprova que totes
les carpetes de còpies siguin en aquest servidor.

## Connecta’t a Waitron Cloud durant la configuració {#setup-cloud-sign-in}

Obre la configuració a l’adreça pròpia del servidor, normalment `https://waitron.local`, no a la
seva adreça IP. Tria
**Prepara el teu restaurant** i introdueix les dades de l’administrador. Si apareix **Inicia sessió
a Waitron Cloud**, tria aquesta opció i entra al compte o crea’n un. La configuració continua al
formulari del local a la mateixa pestanya. El servidor connecta el local a Cloud després que el
desis i es reiniciï. L’última pàgina de la configuració diu si el servidor
s’ha connectat; també ho pots comprovar a **Sistema → Serveis al núvol**.

El formulari del local mostra el compte de Waitron Cloud amb què has iniciat sessió. Si no és el
correcte, tria **Utilitza un altre compte** i torna a iniciar sessió. La configuració conserva les
dades de l’administrador.

Fins que desis el local, pots tornar a començar l’inici de sessió si caduca o si canvies de
dispositiu. En un altre dispositiu, obre la configuració a la mateixa adreça i torna a introduir les
dades de l’administrador. En tornar a començar, l’inici de sessió anterior deixa de funcionar.

Si el compte de prova de Cloud té un sol negoci espanyol sense NIF ni locals, escriu el nom
a **Nom del local** o el carrer i el número a la primera línia de l’adreça. Tria un suggeriment,
comprova l’adreça i completa els camps que falten. Si el domicili fiscal és diferent, desmarca
l’opció que indica que coincideix amb l’adreça del local i escriu també a la primera línia del
domicili fiscal. Waitron pot enviar a Google Maps el que escriguis en aquests camps per obtenir
suggeriments. També pots introduir les adreces a mà.

Amb la sessió iniciada, pots deixar en blanc el servidor de correu al pas del correu i
[Cloud envia els teus correus](email.md#set-up). Si no, indica el servidor de correu.
Si no pots acabar d’iniciar sessió, tria **Omet** i connecta’t més tard des de **Serveis al núvol**.
Si omets aquest pas o importes una configuració, escriu les adreces a mà i indica el servidor de correu.

Si la sessió caduca o la tanques abans de registrar el local, acaba de desar-lo.
A **Sistema → Serveis al núvol**, inicia sessió a Waitron Cloud i fes servir el mateix
compte per acabar el registre.

## Activa o desactiva l’accés remot del personal {#remote-access}

Per obrir el tauler des de fora, inicia la sessió com a administrador al servidor principal. A **Sistema → Serveis al núvol**, activa **Accés remot** i després **Tauler fora del restaurant**. Comprova si el servidor pot enviar codis d’accés per correu i tria **Activa**. Obre l’adreça que apareix sota l’interruptor per iniciar la sessió.

Si desactives **Tauler fora del restaurant**, es tanquen les sessions externes i la carta en línia continua disponible. Si desactives **Accés remot**, es desactiven tots dos. Quan tornis a activar l’accés remot, activa el tauler per separat.

En un servidor de preparació, obre **Sistema → Serveis al núvol**
i inicia sessió a Waitron Cloud amb el compte que ja tens. La mateixa pestanya
torna al servidor per connectar el local. Deixa-la oberta. Si la connexió s’interromp, torna a
iniciar sessió a Waitron Cloud a la mateixa pestanya. Si l’has tancada i Waitron indica
que la sol·licitud anterior encara és activa, espera que caduqui abans de tornar-ho a provar.

Si Waitron et demana revisar les dades de connexió, obre la configuració del local. Comprova el
nom i l’adreça desats a **Local** i les dades fiscals a **Negoci**. Torna-ho a provar.

Inicia la prova gratuïta del local a **Facturació** per fer servir l’accés remot. **Serveis al núvol** indica quan cal
la prova per accedir-hi a distància. Un cop iniciada, actualitza l’estat per comprovar
la connexió.

Si se’t demana en activar l’accés remot, [confirma l’inici de sessió](staff.md#account-access).
Per desactivar-lo no cal tornar-lo a confirmar.

Si **Serveis al núvol** diu que una carta importada està sense publicar, tria
**Revisa i publica**, després **Publica ara**, i torna a connectar. Si hi ha una versió programada,
cancel·la-la abans a **Versions programades**. Després del pas a les vendes reals, l’adreça impresa
de la carta obre la versió que has publicat. Si els enllaços i codis QR impresos
d’una carta importada han de deixar de funcionar perquè l’has eliminada o n’has canviat l’adreça,
**Serveis al núvol** t’avisa abans de connectar, i indica la carta després del pas. Per tornar a fer servir
l’adreça impresa, escriu-la a **Carta per als clients** d’una carta publicada, activa **En línia** i desa.
Si es perd la resposta al pas, tria **Comprova la connexió**.

Després de restaurar una còpia, [connecta el servidor a Cloud](backup-recovery.md#after-recovery),
encara que la còpia es fes amb el local connectat.

Si algú atura l’accés a Cloud al servidor o elimina el local de Waitron Cloud, **Serveis al núvol**
indica que l’accés ha acabat. Si indica **Aquest restaurant ja ven en un altre servidor**,
[apaga el servidor de preparació](going-live.md#switch-off). Si un altre servidor ha substituït aquest,
la pàgina ho indica, i **Torna a connectar** pregunta abans, perquè l’altre servidor perdrà l’accés a
Cloud quan aquest servidor quedi connectat. Quan aparegui l’opció de tornar a connectar al principal, aquesta opció
demanarà a Waitron Cloud el mateix local. Tria **Obre Cloud** i demana al propietari de Cloud que hi aprovi la sol·licitud.
De tornada al servidor, tria **Comprova la connexió** i després **Connecta aquest local**.
Si la pàgina indica llavors que el local pertany a un negoci diferent del triat, el propietari
de Cloud pot tornar a obrir la mateixa sol·licitud i triar el negoci correcte. En canvi,
**Torna a connectar** afegeix el local a Waitron Cloud com a local nou, i els codis QR ja impresos no
obriran la seva carta. Si el codi ha caducat, tria abans **Torna a començar**. Si l’accés
remot està desactivat, activa **Accés remot**. En un servidor de demostració o de preparació,
**Torna a connectar** afegirà el local a Waitron Cloud com a local nou. Si després
apareix **Inicia sessió a Waitron Cloud**, tria aquesta opció per acabar.

Si ha caducat la demostració de Cloud, encara pots fer servir la demostració al servidor.

Si Cloud diu que un altre servidor ha pres el relleu i aquest no ho ha pogut confirmar,
comprova quin gestiona el local abans de tornar a connectar-t’hi.

Mantén **Accés remot** activat si els clients fan servir la carta en línia. Si el desactives,
ja no hi podran fer comandes i els codis QR impresos ja no obriran la carta.
Si has obert el tauler des de fora, també es tancarà aquí. Tingues a mà l’adreça
local del servidor.

Al servidor principal, obre **Sistema → Serveis al núvol**, desactiva **Accés remot**
i confirma amb **Desactiva**. Tria **Cancel·la** per mantenir-lo activat.
Els altres serveis de Cloud continuen connectats.

L’interruptor **Accés remot** mostra la tria desada. Si falla un canvi, revisa la tria desada i actualitza
l’estat per tornar a provar la connexió. A **Més**, si atures l’accés a Cloud, atures tots
els serveis de Cloud.

Si durant cinc minuts el servidor detecta que potser els clients no poden obrir la teva carta en línia, la campana t’avisa i **Ves a Serveis al núvol** obre aquesta pàgina.

## Envia informes d’errors automàticament {#error-reports}

L’enviament automàtic d’informes d’errors està activat per defecte, excepte a la demostració. Pots desactivar-lo
a **Revisa i activa el servidor** durant la configuració o a **Sistema → Serveis al núvol**.
Quan es connecta per primera vegada a Cloud, el servidor també pot enviar errors anteriors.
Si desactives l’enviament abans de connectar, no n’envia cap. Quan restaures una còpia
de seguretat, torna l’opció desada en aquella còpia.
A **Serveis al núvol**, obre **Més** si el servidor està connectat. Tria **Què s’envia** al costat d’**Informes d’errors automàtics**
per veure què comparteix el servidor i, si està disponible, un exemple d’informe.
La llista `logs` de l’exemple sempre és buida. Els informes automàtics no inclouen
línies del registre.

Quan el servidor està connectat a Waitron Cloud, envia els codis d’error, l’origen, la versió
de Waitron, les hores i el nombre d’incidències amb el registre de Cloud del servidor.
Si una incidència oberta es repeteix, només compta una vegada. El servidor conserva els informes
mentre no pot contactar amb Cloud. Si desactives els informes d’errors, es descarten els pendents.

El servidor també informa quan Waitron no s’inicia. Aquest informe conté les mateixes dades i, si
l’error és desconegut, pot incloure el nom de la funció de Waitron on s’ha aturat. Es desactiva amb
la mateixa opció.

## Aprova la recuperació del compte del propietari a Cloud {#cloud-owner-recovery}

Verifica primer el correu a la pàgina de recuperació de Cloud. Al local, obre
**Sistema → Serveis al núvol** al principal vinculat i tria **Més → Recupera un compte de titular de Cloud**.
Cal tenir la sessió iniciada com a administrador del servidor. Si t’ho demana, inicia sessió com a administrador.

Comprova el correu i el compte. Si aproves
la recuperació, pots acabar a la mateixa pàgina de Cloud i tornar a configurar
l’inici de sessió. Si rebutges la recuperació, la sol·licitud es tanca definitivament.
Si cancel·les, no envies cap decisió. Quan consti l’aprovació, torna a la mateixa pàgina
de recuperació de Cloud per acabar.

## Comprova l’inici d’emergència a Cloud {#cloud-emergency}

Al principal, obre **Sistema → Serveis al núvol** i selecciona **Inici d’emergència a Cloud**.
Indica si Cloud confirma que està disponible, l’adreça del local a Cloud i quan es van comprovar
les dades per última vegada. Si Cloud no ofereix l’inici d’emergència, la fila no apareix.

Si l’inici d’emergència està desactivat, el pla Connected està inactiu o falta un mètode de
pagament, tria **Més → Obre el compte de Cloud** per resoldre-ho. Si Cloud encara no pot obrir el local,
l’allotjament no està disponible per a aquest local. La finestra identifica les dades anteriors.
El preu diari és orientatiu i no inclou l’IVA.

Si pots gestionar el servidor, també hi veuràs qui té autorització i qui encara ha de configurar
l’autenticació de dos factors al perfil. La finestra no obre el local.

Si el principal deixa de respondre, mantén obert el punt de venda. A la pantalla vermella,
tria **Inicia el local al núvol** per veure el codi QR de l’adreça de Cloud. Escaneja’l amb
el telèfon o tria **Obre aquí** per sortir del punt de venda i obrir l’adreça al navegador.
**Tanca** torna al punt de venda.

Tingues a mà la clau mestra del paquet de recuperació, la contrasenya de Waitron i un codi
d’autenticació o de recuperació. Les claus d’accés no hi funcionen. L’opció només apareix
quan Cloud ofereix allotjament d’emergència al local.

Quan estigui disponible, a la primera pàgina del paquet de recuperació també hi trobaràs el codi QR
amb l’adreça de Cloud a sota. Guarda el paquet sota clau fora del servidor. Si **Còpies de seguretat**
diu que el paquet no té el codi QR de Waitron Cloud, [imprimeix-ne un de nou](backups.md#recovery-pack)
abans que et calgui. A la finestra de Cloud, l’opció d’imprimir el paquet de recuperació obre **Còpies de seguretat**.

A la còpia bloquejada, inicia sessió amb el correu de Waitron, la contrasenya i el codi
d’autenticació o tria **Fes servir un codi de recuperació**. Comprova el nom, l’hora en què
es va aturar la còpia i quan Cloud va tenir l’última notícia del servidor antic.
Si no es pot consultar l’estat de Cloud, tria **Torna-ho a provar**. Aquesta pàgina encara
no permet fer la declaració ni obrir el local.
