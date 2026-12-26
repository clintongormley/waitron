# Lectors de targetes

Obri **Lectors de targetes** a **Equipament** per veure tots els lectors i si funcionen.
Si veus un punt ambre a la columna **Bateria**, queda un 20 % de càrrega o menys. Carrega el lector.
Si no hi veus el percentatge, comprova la càrrega al lector mateix.

Si totes dues llistes perden la connexió amb el servidor, **Torna-ho a provar** torna a carregar
alhora Lectors de targetes i Altres datàfons.

Fes clic a la fila del lector per a canviar-li el nom o activar **Imprimix el seu justificant**.
**Usat per** mostra els dispositius on s’ha triat el lector al dispositiu mateix i els perfils
de dispositiu que l’inclouen. Tria **Canvia-ho a Perfils de dispositiu** per a canviar els perfils que l’usen.

Per a editar el lector en una pestanya nova, mantín premuda la tecla Ctrl (Cmd al Mac) i fes clic
a la fila o a **Edita…** al menú **⋮**. Per a consultar-ne l’estat en una pestanya nova, fes el mateix
amb **Detalls** al mateix menú.

Perquè el personal puga escanejar el lector quan l’agafa, tria **Etiqueta QR…** al menú i
enganxa l’etiqueta al lector. Amb Chrome en un telèfon Android, **Etiqueta adhesiva NFC…**
permet gravar una etiqueta que el personal pot llegir acostant-hi el telèfon.

## Connecta el proveïdor de targetes {#connect-provider}

Els lectors cobren a través del teu compte de SumUp o Stripe. Connecta el proveïdor abans
d’afegir lectors. Fins que en connectes un, a **Lectors de targetes** veuràs **Connecta un proveïdor de targetes**
en lloc d’**Afig un lector de targetes**. Tria esta opció, selecciona la fila del proveïdor,
introduïx les dades d’accés i tria **Guarda**. Per a SumUp, introduïx la **Clau d’API**.
Si la clau dona accés a més d’un comerç, tria’n un a **Comerç**. En guardar, tornes a
**Lectors de targetes**. Consulta [Configura un proveïdor de targetes](modules.md#set-up).

## Practica un pagament amb targeta {#demo-card-reader}

En un servidor de demostració o de preparació, inicia un pagament amb targeta a la caixa.
Al **Lector de targetes de demostració**, tria **Aprova**, **Rebutja** o **Sense resposta**.
El servidor simula el pagament. Tria **Cancel·la el pagament** per a tornar a Cobrar abans d’enviar res.

Per a practicar la comprovació d’un pagament sense resposta, tria **Sense resposta**. A **Pagaments**
del tauler, tria **Comprova amb el proveïdor** i confirma. La prova s’acaba sense registrar cap càrrec.

## Prova un lector SumUp {#test-sumup}

En un servidor de preparació, tria **Prova…** al menú **⋮** del lector. **Cobra 1,00 €** fa un
cobrament real quan acostes la targeta. Tot seguit, Waitron demana la devolució. SumUp es pot
quedar una comissió.

La prova continua si tanques la finestra. Torna a triar **Prova…** per a vore el resultat.
Espera que et tornen els diners abans de reiniciar el servidor. El reinici esborra el resultat
i pot interrompre la devolució. Si dubtes del cobrament o de la devolució, comprova el compte
de SumUp abans de repetir la prova.

## Afig un lector {#add-reader}

Tria **Afig un lector de targetes** al costat del títol. Si tens més d’un proveïdor connectat,
tria’n un primer. La llista mostra els lectors del teu compte amb el proveïdor.

- Si el lector **encara no està en Waitron**, canvia-li el nom si vols i tria **Afig**.
- Si hi diu **Retirat o desactivat**, tria **Afig** per a recuperar-lo.

Si no hi veus el lector, tria **Aparella un lector nou**. Si és un SumUp Solo, seguix els passos
d’[Aparella un SumUp Solo nou](card-readers.md#pair-sumup). Amb Stripe, **Aparella un lector nou**
et demana l’**ID del lector** de Stripe, que comença per `tmr_`.

Quan afiges o recuperes un lector, Waitron et pregunta quins perfils de dispositiu hi cobren
amb targeta. Si és nou, hi trobaràs marcats tots els perfils que hi poden cobrar. Si el recuperes,
no n’hi haurà cap de marcat. Marca els que vullgues i tria **Fet**, o **Afig un altre lector**
per a guardar i tornar a la llista. Desmarca’ls tots per deixar-lo sense perfils. Pots marcar els perfils
que tenen activat **Cobra amb targeta en un lector connectat**.

Per a triar el lector d’un sol dispositiu, obri **Dispositius** a **Equipament**, fes clic a la fila
del dispositiu i tria el **Lector de targetes**.

## Aparella un SumUp Solo nou {#pair-sumup}

Si el Solo encara no està en el teu compte de SumUp, aparella’l amb el codi que mostra el lector.
L’aparellament en desactiva l’ús autònom.

A **Afig un lector de targetes**, tria **Aparella un lector nou**. Al Solo, tanca la sessió
i obri **Connections**, **Cloud API** i **Connect**, en este ordre. Hi veuràs un codi.
A **Aparella un lector SumUp nou**, escriu un **Nom** i el codi a **Codi d’aparellament**
i tria **Aparella**. Quan el Solo ho confirme, Waitron et preguntarà quins perfils de dispositiu
hi cobren amb targeta, com a [Afig un lector](card-readers.md#add-reader).

## Sense connexió o Desconegut {#offline-unknown}

A **Estat**, **En línia** amb un punt verd indica que el proveïdor diu que el lector està connectat.
**Sense connexió** amb un punt ambre indica que diu que no ho està. **Desconegut** amb un cercle gris
indica que Waitron no ha pogut obtenir l’estat del proveïdor. Els estats s’actualitzen cada minut.

Si hi diu **Sense connexió**, comprova que el lector estiga encés, carregat i connectat.
**Detalls**, al menú del lector, mostra quan el proveïdor l’ha vist per última vegada, com es connecta
i qui el porta, si se sap. **Torna a comprovar** ho torna a consultar al proveïdor.

Un lector **No disponible** o **Desaparellat** està desactivat i no cobra. Consulta [Elimina](card-readers.md#remove).

## Elimina {#remove}

Busca el lector i tria **Elimina…** al menú. La confirmació indica què passarà al compte del proveïdor
i quins dispositius i perfils deixaran d’usar el lector. Tria **Elimina**. Si SumUp està connectat,
també es trau el lector del compte de SumUp. Un lector de Stripe o de SumUp amb SumUp desconnectat
continua registrat al proveïdor.

Si el lector està cobrant, encara no el pots eliminar.

Si el proveïdor no confirma l’eliminació, el lector continua a la llista com a **No disponible** i no cobra.

Per a tornar a usar un lector eliminat, tria **Afig un lector de targetes**. Si encara és al compte
del proveïdor, hi diu **Retirat o desactivat**. Tria **Afig** i torna a marcar els perfils.
Si l’havies triat en un dispositiu, torna’l a triar a **Dispositius**. Si s’ha tret del compte
de SumUp, cal [tornar-lo a aparellar](card-readers.md#pair-sumup).

## Altres datàfons {#other-card-machines}

A **Altres datàfons**, dins de **Lectors de targetes**, afig cada datàfon que no es connecta
a Waitron perquè el personal puga registrar els pagaments a mà a la caixa. Tria **Afig un datàfon**,
posa-li un nom i tria **On van els pagaments** (**Compte de SumUp** o **Un altre banc**).
Tria **Guarda**. Per a traure un datàfon de la llista, tria **Trau** al costat del nom i després **Guarda**.
A la caixa, seguix els passos d’[Usa un altre datàfon](table-service.md#outside-card).
