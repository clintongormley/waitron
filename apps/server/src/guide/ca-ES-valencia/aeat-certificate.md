# Tria un certificat que pugues fer servir durant la configuració

Per a un local d’Espanya en mode real, tria el fitxer del certificat `.pfx` o `.p12` i escriu la
contrasenya que vas fer servir en exportar-lo. La configuració no te’l demana ni a Demostració
ni a Preparació.

## Revisa les dades del local {#venue-details}

Si comences de zero en mode real a Espanya, tria el certificat abans d’introduir les dades del
local. Revisa el nom legal perquè ix als tiquets. Completa les dades que falten.

Amb un certificat personal, revisa el nom i el NIF suggerits. Si són els del teu assessor,
substituïx-los pels del teu negoci. Amb un certificat d’empresa, pots corregir el nom.
Per a canviar un NIF de només lectura, torna arrere i tria el certificat correcte.

## Corregix un fitxer rebutjat {#refusals}

L’assistent de configuració comprova el fitxer abans de fer la prova fiscal o de crear el local.
Si la contrasenya és incorrecta, en veuràs el motiu sota **Contrasenya del certificat**.
Si el fitxer no es pot obrir, fa servir un xifratge antic, no inclou la clau privada, ha caducat,
encara no és vàlid o correspon a un altre NIF, veuràs l’explicació sota **Fitxer del certificat**.

Corregix la contrasenya o tria un altre fitxer i prem **Següent**. Si falta la clau privada o el xifratge és antic, torna a exportar el certificat
amb la clau privada i un xifratge modern. A la pantalla del certificat veuràs com exportar-lo.
Si encara es rebutja el fitxer exportat des d’un Mac i també tens el certificat instal·lat al
Firefox, exporta’l des del Firefox.

La prova fiscal es fa en configurar el servidor. Si l’AEAT rebutja el certificat, prem **Edita** al costat del certificat a la pàgina de revisió i tria un altre fitxer.

Si el fitxer correspon a un altre NIF, tria el certificat del local. Si el NIF del local és incorrecte,
prem **Enrere** i corregix-lo. Si l’assistent indica que ja no pots canviar les dades, tria
**Abandona este intent** i després **Introduïx les noves dades de configuració**.
Si no tens esta opció, tria **Torna a començar**.

Si es rebutja el certificat quan acabes una configuració interrompuda, corregix-lo primer.
Abans de continuar, l’assistent et tornarà a demanar que confirmes que vas iniciar la configuració.

Si el servidor no ha pogut comprovar el certificat, torna a prémer **Següent** a l’assistent o
**Guarda** a la finestra del certificat. Si la comprovació no acaba després de diversos intents,
torna a exportar el certificat amb un xifratge modern o tria un altre fitxer.

Si la configuració es para durant l’activació, seguix [els passos de recuperació](backup-recovery.md#interrupted-setup).

## Repetix la comprovació a Ajustos del local {#dashboard-check}

Obri **Ajustos del local → Negoci** per a instal·lar o substituir el certificat. Si se’t demana en
instal·lar-lo, [confirma l’inici de sessió](staff.md#account-access).

En un servidor de preparació pots instal·lar-lo quan vulgues. Les vendes de pràctica no s’envien
mai a l’Agència Tributària.

Si després d’instal·lar-lo no es carreguen les dades del certificat, tria **Torna-ho a provar** per a
llegir el certificat guardat sense haver de tornar a instal·lar-lo.

Si la substitució falla per un error HTTP o per una fallada inesperada de la comprovació, el
certificat actual continua instal·lat. Comprova la connexió a internet o tria un altre fitxer
a la finestra. Prem **Guarda** per a repetir la comprovació o **Cancel·la** per a eixir sense
substituir el certificat actual.
El codi d’estat HTTP per si sol no et diu si val la pena esperar.

Si la fitxa indica que l’AEAT no ha acceptat el certificat, els registres fiscals queden
pendents. Instal·la un certificat nou.

## Consulta què s’ha observat {#diagnosis}

Si tornes a prémer **Guarda** i encara no saps què ha fallat, obri **Diagnostica la connexió**
des de la fitxa del certificat a **Ajustos del local → Negoci** o després que es rebutge un certificat.
Obrir el tauler no envia cap consulta. El tauler separa **Observació**, **Causa** i
**Opcions disponibles**. Un codi d’estat HTTP o una connexió tancada no expliquen per si sols
per què ha fallat la sol·licitud. Si la comprovació troba què li passa al fitxer, el tauler ho diu
i no mostra **Causa**.

## Tria què vols examinar {#diagnosis-source}

Tria **Certificat instal·lat** per a examinar el fitxer guardat en este servidor o
**Substitut triat, sense instal·lar** per a examinar el fitxer i la contrasenya que tries ací.
Prem **Utilitza este certificat** i després **Torna a llegir**. El servidor comprova el fitxer
triat sense fer cap consulta per la xarxa. No fa servir el certificat instal·lat en lloc del substitut.
Si no hi ha cap certificat instal·lat, el tauler demana directament el fitxer i la contrasenya.

El **Registre d’instal·lació guardat** descriu una instal·lació anterior. El tipus de certificat
i l’hora d’instal·lació només es confirmen per al certificat actual quan el tauler indica que el
fitxer coincidix amb el registre. Si la comprovació local va bé, veuràs l’entorn configurat,
la destinació i el tipus de fitxer del certificat.

## Inicia la sessió des del mateix tauler {#diagnosis-authority}

Si pots llegir la fitxa però no pots gestionar el sistema, tria **Inicia la sessió amb permís per gestionar el sistema**
o **Para**. Si inicies la sessió, pot canviar el compte del tauler. Després de qualsevol canvi
de compte o de permisos, torna a triar el fitxer i a introduir la contrasenya, prem
**Utilitza este certificat** i després **Torna a llegir**.
Iniciar la sessió no reprén la comprovació ni l’acció de guardar.

## Interpreta el resultat {#diagnosis-results}

Si la comprovació local va bé, **Comprova** envia una sola consulta de lectura amb el fitxer
del certificat triat. No envia cap factura ni instal·la res. **Torna a comprovar** inicia un altre
intent. El tauler no ho torna a provar automàticament. El resultat de la consulta descriu aquell
intent i no garantix que el proper enviament vaja bé.
[Estat del servidor explica quins registres estan pendents](box-status.md#retry-now).

La comprovació disposa de 30 segons per a obrir el fitxer, connectar-se i llegir la resposta, i
de fins a dos segons més per a alliberar els recursos. Una resposta massa gran, un temps d’espera
esgotat, una resposta il·legible i una resposta HTTP són observacions diferents. Si el navegador
perd la resposta, el resultat no està disponible i no s’ha determinat cap causa remota.
Pots triar **Torna a llegir** per a repetir la comprovació local o **Para**.

Si mentrestant ha canviat el certificat instal·lat, tria **Para i torna a carregar la fitxa guardada**.
Es tanca el diagnòstic i es llig la fitxa com de costum amb la sessió iniciada. Torna a obrir
el diagnòstic, prem **Utilitza este certificat** i torna a examinar el fitxer abans de repetir
la consulta. **Torna a llegir** no pot reutilitzar la versió anterior.

## Para el diagnòstic, copia les dades o tria un substitut {#diagnosis-stop}

Prem **Para** o la tecla Esc per a cancel·lar l’intent i tancar el tauler. El diagnòstic no canvia
el certificat instal·lat ni els registres fiscals. Si tries **Copia les dades observades**, es
copia un resum del diagnòstic sense el fitxer, la contrasenya ni les dades d’identitat del certificat.

Tria **Instal·la el certificat**, **Substituïx el certificat** o **Canvia el fitxer triat** per a tornar a l’editor.
Només el botó **Guarda** de l’editor pot instal·lar un certificat després de fer les seues comprovacions.
El tauler de diagnòstic no pot reparar la configuració de xarxa del servidor ni resoldre un rebuig
extern persistent. Les dades et poden ajudar a decidir què fer, però repetir la mateixa comprovació
no resol el problema.
