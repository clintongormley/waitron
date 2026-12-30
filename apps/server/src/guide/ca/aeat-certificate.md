# Tria un certificat que puguis fer servir durant la configuració

A **Inicia un restaurant nou**, per a un local d’Espanya, tria el fitxer del certificat `.pfx` o `.p12` i escriu la
contrasenya que vas fer servir en exportar-lo. La configuració no te’l demana ni a Demostració
ni a Preparació.

## Revisa les dades del local {#venue-details}

Si a **Inicia un restaurant nou** tries **Comença de zero** per a un local d’Espanya, tria el certificat abans d’introduir les dades del
local. Revisa el nom legal perquè surt als tiquets. Completa les dades que faltin.

Amb un certificat personal, revisa el nom i el NIF suggerits. Si són els del teu assessor,
substitueix-los pels del teu negoci. Amb un certificat d’empresa, pots corregir el nom.
Per canviar un NIF de només lectura, torna enrere i tria el certificat correcte.

## Corregeix un fitxer rebutjat {#refusals}

L’assistent de configuració comprova el fitxer abans de fer la prova fiscal o de crear el local.
Si la contrasenya és incorrecta, en veuràs el motiu sota **Contrasenya del certificat**.
Si el fitxer no es pot obrir, fa servir un xifratge antic, no inclou la clau privada, ha caducat,
encara no és vàlid o correspon a un altre NIF, veuràs l’explicació sota **Fitxer del certificat**.

Corregeix la contrasenya o tria un altre fitxer i prem **Següent**. Si falta la clau privada o el xifratge és antic, torna a exportar el certificat
amb la clau privada i un xifratge modern. A la pantalla del certificat veuràs com exportar-lo.
Si encara es rebutja el fitxer exportat des d’un Mac i també tens el certificat instal·lat al
Firefox, exporta’l des del Firefox.

La prova fiscal es fa en configurar el servidor. Si l’AEAT rebutja el certificat, prem **Edita** al costat del certificat a la pàgina de revisió i tria un altre fitxer.

Si el fitxer correspon a un altre NIF, tria el certificat del local. Si el NIF del local és incorrecte,
prem **Enrere** i corregeix-lo. Si l’assistent indica que ja no pots canviar les dades, tria
**Abandona aquest intent** i després **Introdueix les noves dades de configuració**.
Si no tens aquesta opció, tria **Torna a començar**.

Si es rebutja el certificat quan acabes una configuració interrompuda, corregeix-lo primer.
Abans de continuar, l’assistent et tornarà a demanar que confirmis que vas iniciar la configuració.

Si el servidor no ha pogut comprovar el certificat, torna a prémer **Següent** a l’assistent o
**Torna a validar** a la finestra del certificat. Si la comprovació no acaba després de diversos intents,
torna a exportar el certificat amb un xifratge modern o tria un altre fitxer.

Si la configuració s’atura durant l’activació, segueix [els passos de recuperació](backup-recovery.md#interrupted-setup).

## Repeteix la comprovació a Ajustos del local {#dashboard-check}

Obre **Ajustos del local → Negoci** per instal·lar o substituir el certificat. Si se’t demana en
instal·lar-lo, [confirma l’inici de sessió](staff.md#account-access).

Tria el fitxer, introdueix la contrasenya i prem **Continua**. Revisa el nom o raó social i el NIF i prem **Valida el certificat**. La finestra continua oberta mentre Waitron consulta l’AEAT. Quan vegis **Vàlid**, prem **Desa** per instal·lar el certificat.

En un servidor de preparació pots instal·lar-lo quan vulguis. Les vendes de pràctica no s’envien
mai a l’Agència Tributària.

En un servidor de preparació, **Canvia** i **Substitueix el certificat**, a la [pàgina Passa a En servei](going-live.md#before-you-start), obren la mateixa finestra.

Si després d’instal·lar-lo no es carreguen les dades del certificat, tria **Torna-ho a provar** per
llegir el certificat desat sense haver de tornar a instal·lar-lo.

Si en substituir el certificat l’AEAT respon amb un error o la comprovació falla de manera
inesperada, el certificat actual continua instal·lat. Prem **Torna a validar** per repetir la comprovació o **Enrere** per triar un altre fitxer o sortir amb **Cancel·la**.

Un cop En servei, si la fitxa indica que l’AEAT no ha acceptat el certificat, els registres fiscals queden
pendents. Instal·la un certificat nou.

## Valida el certificat instal·lat {#validate}

Quan hi ha un certificat instal·lat, la seva fitxa a **Ajustos del local → Negoci** té
**Valida el certificat**. Prem-lo i després prem **Valida**. Waitron comprova les dates i el NIF del
certificat. Si són correctes, ho consulta a l’AEAT.

Reps una d’aquestes tres respostes:

- **Vàlid**: l’AEAT ha acceptat el certificat.
- **No vàlid**: el certificat ha caducat, encara no és vàlid, correspon a un altre NIF, l’AEAT no l’ha
  acceptat o no permet enviar registres per al teu NIF. Prem **Substitueix el certificat** per
  instal·lar-ne un altre.
- **No s’ha pogut comprovar**: Waitron no ha pogut llegir el fitxer del certificat, no ha pogut
  contactar amb l’AEAT o ha rebut un error de l’AEAT.
  També pot ser que l’AEAT no respongui.

La finestra indica quin és el motiu. Si hi apareix **Torna a validar**, prem-lo per repetir
la comprovació.

Si pots llegir la fitxa però no tens **Gestiona les còpies de seguretat, les actualitzacions i els certificats**, prem
**Inicia la sessió com a responsable**. Això pot canviar el compte del tauler.

**Vàlid** descriu el certificat en aquell moment i no garanteix que un enviament posterior vagi bé.
[Estat del servidor explica quins registres estan pendents](box-status.md#retry-now).
