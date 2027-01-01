# Questions for the asesor laboral / graduado social

The labour-and-payroll counterpart to [asesor-questions.md](asesor-questions.md) (which is
Verifactu/SIF-scoped, for the *asesor fiscal*). **Labour, payroll and Seguridad Social compliance is a
different advisor's domain** — a *graduado social* or *asesor laboral*, distinct from the fiscal-SIF
asesor — so those questions do not belong in the fiscal list and were homeless until this document.

Sourced from the [workforce & time-record design](../superpowers/specs/2026-07-22-workforce-and-time-record-design.md)
(its §2 legal foundation, §10 carried risks, §11 deferrals) and the fiscal review that surfaced the
card-tip duty ([verifactu-findings.md](verifactu-findings.md) §11). Each item has English context (for
us) and a Spanish formulation (to hand over).

**Nothing here blocks the build.** The registro de jornada legal floor (D1) and full scheduling (D2)
are built; payroll (D3) is deliberately export-not-build and deferred until the gestoría's package is
known. These are **confirm-before-go-live** items and one export-format dependency — not gates.

Created **2026-08-26**. Question IDs are `L#`, stable identifiers, not reading order. On
**2026-10-18** (A793, tips) L6 gained parts (c)–(g) and its framing of DGT V3095-17 was corrected;
see its banner.

> **⚠ Status of the moving parts (checked 2026-08-26).** The load-bearing item — the *registro horario
> digital* Real Decreto (L1) — is **still not approved and not in the BOE**. The 21 July 2026 push to
> the Consejo de Ministros was missed; on 24 July the Economía and Trabajo ministries agreed to
> **postpone approval to September 2026** to reconcile the text (press reporting, *elEconomista* — not
> the BOE itself; confirm on [boe.es](https://www.boe.es) or with the advisor). So the binding regime
> is still the 2019 art. 34.9 floor, which our build already exceeds. The convenio figures and
> LISOS/SS cuantías (L2, L7) are likewise time-varying — treat all three as *of a date*, not settled.

---

## Who to ask

**A *graduado social* or *asesor laboral* with hospitality experience**, and in practice the same
**gestoría** that will run the nómina — they are the operational partner, not just an advisor. The
single most useful fact to extract early is **which payroll package they use and its import layout**
(L4): it fixes the D3 export format, and nothing else does.

The AEPD/biometrics point (L3) is a data-protection question (a DPO or a lawyer), not strictly labour;
it is kept here because it gates a clock-in design decision. The card-tip duty (L6) straddles fiscal
and labour — see its note.

---

## BEFORE GO-LIVE — load-bearing, confirm the legal foundation

### L1. Digital registro horario RD — is it law yet, and what does it require?

**Why it matters.** Our system already produces the art. 34.9 ET *registro de jornada* (start/end per
worker per day, 4-year retention, accessible to the worker, their representatives and the ITSS). We
built it toward the standalone **Real Decreto de registro horario digital** that was in tramitación in
2026 — digital, automatic, interoperable, remote real-time Inspección access, immutability, a
staggered pymes adaptation period. As of the 2026-07-22 research that RD was **not yet published**. If
it now is, it may prescribe specific data fields, an export/access format, or a compliance date that
changes what we must emit.

**Status — checked 2026-08-26 (press, not the BOE).** Still not approved, still not published. The
Consejo de Estado's dictamen (23 Mar 2026) was unfavourable but **non-binding**; its core objection —
that this belongs in a *law*, not a Real Decreto — is **unresolved**, and Trabajo intends to proceed by
RD regardless. The 21 July Consejo de Ministros slot was missed; on 24 July the Economía and Trabajo
ministries agreed to **defer to September 2026**. One live disagreement bears directly on (a): the
**pymes adaptation period** — Trabajo proposes six months, Economía one year. Reconfirm at the BOE and
with the advisor before building to any specific field or date; the text can still change.

> Nuestro sistema genera el registro diario de jornada (art. 34.9 ET): hora de inicio y fin por
> trabajador y día, conservado cuatro años, accesible al trabajador, a sus representantes y a la ITSS.
> Lo hemos diseñado orientándolo al Real Decreto de registro horario digital que estaba en tramitación
> en 2026 (digital, automático, interoperable, con acceso remoto de la Inspección e inmutabilidad).
>
> **(a)** ¿Está ya aprobado y publicado en el BOE ese Real Decreto? En su caso, ¿qué campos de datos
> concretos exige y cuál es el calendario de adaptación para pymes?
>
> **(b)** ¿Impone un formato de exportación o un mecanismo de acceso remoto de la Inspección
> específicos que debamos implementar?
>
> **(c)** ¿Basta nuestro registro (inicio/fin diario, con las pausas registradas en el turno partido)
> o el nuevo texto obliga a registrar algún dato adicional?

### L2. Which provincial convenio de hostelería applies — and its overtime treatment?

> **2026-12-31 (A2691 part 4b).** The question below predates the removal of
> `convenio_config`. The [Contracts design](../superpowers/specs/2026-12-30-contracts-and-rota-rules-design.md)
> gives the owner responsibility for maintaining rule profiles for the venue.

**Why it matters.** Every numeric working-time rule is convenio-sourced and loaded into
`convenio_config` per centro, never hardcoded: max hours, rest, *plus de nocturnidad*, *plus de turno
partido*, the overtime cap and how overtime is compensated. The scheduling guardrails are only as
correct as those figures. Overtime is computed day-by-day as (worked − ordinary jornada) and totalised
per pay period (art. 35.5 ET), but whether a given hour is paid or compensated with rest, and how the
80h/year cap and the 4-month rest window apply, is the convenio's call.

> Las reglas numéricas de jornada las tomamos del convenio colectivo aplicable, nunca codificadas de
> forma fija (se cargan en una configuración por centro): límites de jornada, descansos, plus de
> nocturnidad, plus de turno partido, tope y compensación de horas extraordinarias.
>
> **(a)** ¿Qué convenio de hostelería provincial es aplicable a nuestro local, y cuáles son sus cifras
> vigentes (jornada máxima, descansos, plus de nocturnidad, plus de jornada partida)?
>
> **(b)** Horas extraordinarias: las calculamos día a día como (tiempo trabajado − jornada ordinaria) y
> las totalizamos por periodo de nómina (art. 35.5 ET). ¿Cómo trata este convenio su compensación
> —retribución o descanso dentro de cuatro meses (art. 35.2 ET)— y el tope anual de 80 horas?

### L3. Clock-in by biometrics — worth it, and what DPIA?

**Why it matters.** Clock-in defaults to PIN/card. We do not use biometrics, following the AEPD 2023
guidance (biometrics for presence control are special-category high-risk data; consent is not a valid
basis in an employment relationship; a less-intrusive alternative must be preferred, and a DPIA is
mandatory before processing). We want to confirm biometrics are simply disproportionate for a deli, and
know the process if a business need ever arose.

> El fichaje es por defecto por PIN o tarjeta. No usamos biometría salvo necesidad expresa; conocemos
> la guía de la AEPD (2023): la biometría para control de presencia es dato de categoría especial y
> alto riesgo, el consentimiento no es base válida en la relación laboral, y debe preferirse la
> alternativa menos intrusiva.
>
> **(a)** Para un local de hostelería con fichaje por PIN/tarjeta, ¿hay algún motivo para plantear
> biometría, o es directamente desproporcionada?
>
> **(b)** Si en el futuro se quisiera, ¿qué evaluación de impacto (DPIA) sería obligatoria antes de
> activarla?

### L8. A disagreement over a day's hours: is keeping both versions enough? (added 2026-11-27)

**Why it matters.** The till redesign (owner, 2026-11-27) has a manager approve every finished day's
clock-in and clock-out record: one the worker clocked, one Waitron ended automatically, and any
change. A worker may correct their own times, which then wait for a manager; a manager may change
them, with a reason, which goes to the worker; the worker accepts or disagrees, with a reason. When
they do not agree, both versions stay, each with who wrote it, when and why, and the day is marked
disputed in the record and the export. Waitron does not decide which is right. Until a manager
approves it, a day counts in totals and the export as recorded, marked not approved (owner,
2026-11-27).

Our reading, not yet confirmed: no rule in force says how a record is corrected or a disagreement
settled (research Q48.9 in [2026-11-06-adviser-labour.md](research/2026-11-06-adviser-labour.md));
ET art. 34.9 only requires the daily record, kept four years and open to the worker, their
representatives and the ITSS. The unapproved draft decree (arts. 2.2.b and 4.b) would record a
disagreement without resolving it. That it is then settled outside Waitron, through the ITSS or a
labour court with the record as evidence, is our belief and was not researched. The owner chose to
build it this way and ask for confirmation.

> En nuestro sistema, un responsable aprueba el registro de cada jornada (entrada, salida y pausas)
> una vez terminada, tanto si lo fichó el trabajador como si el sistema cerró la jornada
> automáticamente al faltar el fichaje de salida. El trabajador puede corregir sus propias horas (la
> corrección queda pendiente de aprobación) y el responsable puede modificarlas indicando un motivo;
> el trabajador acepta la modificación o manifiesta su desacuerdo, también con un motivo. Si no hay
> acuerdo, se conservan ambas versiones, cada una con su autor, fecha y motivo, y la jornada consta
> como «en desacuerdo» en el registro y en la exportación; el sistema no decide cuál es la correcta.
> Mientras no se aprueba, la jornada cuenta en los totales y en la exportación tal como se registró,
> marcada como «pendiente de aprobación».
>
> **(a)** ¿Cumple este tratamiento del desacuerdo con el art. 34.9 ET? ¿Exige alguna norma, criterio
> de la Inspección de Trabajo o el convenio aplicable resolverlo de otro modo (por ejemplo, que
> prevalezca una de las versiones o que intervenga la representación legal de los trabajadores)?
>
> **(b)** Si no hay acuerdo, ¿cómo se resuelve en la práctica (denuncia ante la Inspección de Trabajo,
> reclamación ante el juzgado de lo social) y qué valor tiene un registro que conserva ambas versiones
> con su autoría?
>
> **(c)** ¿Es correcto contar la jornada no aprobada tal como se registró, o debe excluirse de los
> totales hasta su aprobación?

---

### L9. Hours owed, public holidays inside a holiday, and paying holiday days (added 2026-12-30)

**Why it matters.** Waitron will work out, for each person and month, the hours over or under their
contract, the time off they are owed and the holidays they have left, and put it all in the payroll
file. The rules are in the
[contracts and rota rules design](../superpowers/specs/2026-12-30-contracts-and-rota-rules-design.md)
("Hours owed" and "Rule profiles"). The owner asked on 2026-12-30 for parts (f) and (h) to be recorded. An answer
changes a figure or a sum, not what the screens are for.

> **(a)** Contamos las horas adicionales por mes: una semana floja compensa una semana fuerte del mismo
> mes. ¿Es correcto, o hay que contarlas por semana o por día?
>
> **(b)** Si en un mes la persona trabaja menos horas de las de su contrato, restamos la diferencia de
> las horas que tiene pendientes de librar. ¿Es válido sin marcarlo expresamente como descanso
> compensatorio?
>
> **(c)** A quien trabaja un festivo y no recibe otro día libre a cambio, ¿hay que pagarle al menos un
> 75 % más por esas horas (art. 47 del RD 2001/1983 y sentencia del Tribunal Supremo de 18/12/2020)?
>
> **(d)** Si un festivo cae dentro de las vacaciones, contadas en días naturales, ¿cuenta como un día de
> vacaciones? Así lo resolvió la Audiencia Nacional el 16/09/2026 para contact center, según un resumen;
> no hemos leído la sentencia. ¿Qué dice nuestro convenio?
>
> **(e)** Las horas trabajadas de menos caducan a los doce meses (art. 34.2 ET) o al terminar el
> contrato, y nunca las descontamos del salario. ¿Es correcto? ¿El límite del 10 % se mide sobre la
> jornada anual del contrato?
>
> **(f)** Al terminar el contrato, valoramos cada día de vacaciones pendiente en el salario bruto anual,
> con las pagas extraordinarias, dividido entre 365. ¿Es la forma correcta, o hay que dividir entre 360
> u otra cifra?
>
> **(g)** El art. 12.5.i) del ET dice que las horas complementarias «se retribuirán como ordinarias». ¿Hay
> que pagarlas siempre, o se pueden compensar con descanso si el trabajador a tiempo parcial está de
> acuerdo o lo permite el convenio?
>
> **(h)** Precio de la hora. Lo calcularemos así:
>
> - Horas de un año = horas semanales × ((365 − 30 días de vacaciones) ÷ 7 − 14 festivos ÷ 6). Con 40
>   horas semanales salen 1.821.
> - Hora ordinaria = salario bruto del año, con las pagas extraordinarias, ÷ esas horas. Con 1.500 € al
>   mes y 14 pagas: 21.000 ÷ 1.821 = 11,53 €. Es el precio de una hora adicional si el contrato no fija
>   otro.
> - Recargo de noche y de festivo = un porcentaje de otra cifra más baja, el salario del año ÷ (horas
>   semanales × 365 ÷ 7), que con esos datos son 10,07 €.
>
> 1. ¿Es correcta la fórmula de la hora ordinaria? Según un resumen que hemos leído, el Tribunal Supremo
>    (18/02/2026) divide el salario anual entre la jornada anual efectiva y rechaza dividir entre 360 días
>    de 8 horas. Un caso práctico de Iberley (revisado el 16/06/2026) da la misma fórmula y cita las SSTS
>    de 21/02/2007 y 10/11/2009. No hemos leído las sentencias.
> 2. El perfil de reglas permite escribir la jornada anual del convenio (por ejemplo, 1.783 horas) para
>    calcular la hora ordinaria; si está vacía, usamos nuestras 1.821. ¿Es correcto? Quien trabaja 40
>    horas todas las semanas hace entonces unas 38 horas al año de más: ¿cómo hay que contarlas y
>    compensarlas, y en qué momento del año?
> 3. Según Iberley, en la hora ordinaria entran el salario base, la antigüedad, los pluses del puesto y
>    las pagas extraordinarias, y no entran el transporte, el vestuario ni las dietas. ¿Es así también
>    para el día de vacaciones? Waitron solo conoce el salario que se escribe en el contrato: ¿debe
>    escribirse ahí la suma de todos esos conceptos?
> 4. ¿Sobre qué base se aplican los recargos de noche y de festivo? El convenio del metal de Madrid,
>    según Iberley, usa la hora ordinaria (11,53 € en nuestro ejemplo), no la cifra más baja.
>
> Si alguna respuesta no se puede calcular con los datos de Waitron, ¿cómo lo explicamos en pantalla? La pantalla
> dirá «Estimación, según el salario del contrato».
>
> **(i)** Vacaciones no disfrutadas a 31 de diciembre. Entendemos que no se pueden pagar mientras el
> contrato sigue (art. 38.1 ET) y que, según el Tribunal de Justicia de la UE (6/11/2018, asuntos C-619/16
> y C-684/16), no se pierden de forma automática: la empresa debe probar que informó al trabajador y le dio
> la oportunidad de disfrutarlas.
>
> 1. ¿Qué aviso basta, con cuánta antelación, y qué prueba hay que guardar? ¿Sirve que cada persona vea en
>    Waitron sus días pendientes y la fecha límite?
> 2. Sin ese aviso, ¿los días pasan al año siguiente, y hasta cuándo? ¿Se pagan al terminar el contrato
>    también los de años anteriores?
> 3. ¿Puede un convenio decir que se pierden a fin de año?

Source for (i): the Court's press release 165/18 of 6 November 2018
(<https://curia.europa.eu/jcms/upload/docs/application/pdf/2018-11/cp180165en.pdf>), read on 2026-12-30:
"Those rights may lapse only if the employer actually gave the worker the opportunity, in particular through
the provision of adequate information, to take the leave days at issue in good time, which the employer must
prove he has done." Article 38 was read in the BOE's consolidated text the same day. The judgments were not read.

> **(j)** Si la empresa y la persona trabajadora acuerdan acortar o cancelar unas vacaciones
> ya aprobadas, ¿cómo deben dejar constancia del acuerdo? ¿Basta con guardar las fechas anteriores,
> el cambio, quién lo registró y cuándo, o hace falta conservar también la aceptación de la persona?
> ¿Cambia la respuesta si ya han empezado las vacaciones?

### L10. Busy and quiet weeks, paid extra hours, and time off: how the three fit together (added 2026-12-31)

**Why it matters.** The rota planner will let somebody work more than their contract in busy months and
less in quiet ones, up to 10% of the year's hours (182 for 40 hours a week), all of it given back as time
off and none of it paid as extra ([design](../superpowers/specs/2026-12-31-rota-planner-design.md), "The
year"). The law has two sets of rules for hours above the contract, with different dates and limits, and
Waitron must know which one an hour falls under. The owner asked for this question on 2026-12-31 and
decided meanwhile: twelve months for the 182 hours, four for extra hours given back.

> Un restaurante sin acuerdo de distribución irregular quiere que su personal trabaje más en verano y menos
> en invierno, de modo que el año cuadre con la jornada del contrato. Entendemos que hay tres vías:
>
> 1. **Distribución irregular** (art. 34.2 ET): hasta el 10 % de la jornada, preaviso de cinco días y
>    compensación en doce meses. Serían horas ordinarias.
> 2. **Horas extraordinarias pagadas** (art. 35 ET): como máximo 80 al año.
> 3. **Horas extraordinarias compensadas con descanso** en los cuatro meses siguientes: no cuentan para las 80.
>
> **(a)** ¿Es correcto que las horas de la vía 1 no son extraordinarias, no se pagan aparte, no cuentan para
> las 80 y tienen doce meses para compensarse, no cuatro?
>
> **(b)** ¿Cómo se sabe por qué vía va cada hora? Si alguien con 40 horas de contrato trabaja 45 una semana,
> ¿basta con que el cuadrante esté publicado con cinco días de antelación para que las 5 sean de la vía 1? ¿Y
> si se queda una hora más sin preaviso? Nuestra idea es contar primero en la vía 1 todas las horas de más,
> hasta agotar el 10 % del año, y tratar como extraordinarias solo las que pasen de ahí. ¿Es válido?
>
> **(c)** ¿Se pueden usar las tres en el mismo año y con la misma persona: 182 horas de la vía 1, 80 pagadas,
> y además otras compensadas en cuatro meses? ¿Hay que agotar una antes de usar otra? ¿Y se pueden pagar 80 de
> las 182 y compensar con descanso las otras 102?
>
> **(d)** ¿Cómo se cuenta el 10 %? Si alguien trabaja 100 horas de más en verano y 100 de menos en invierno,
> ¿ha usado 100 horas o 200? ¿La base es la jornada anual del convenio o la del contrato (1.821 horas en
> nuestro cálculo para 40 semanales)?
>
> **(e)** Si pasan los doce meses, o termina el contrato, y quedan horas sin compensar, ¿se pagan como
> extraordinarias? ¿Cuentan entonces para las 80, y de qué año? Si con ellas se superan las 80, ¿hay que
> pagarlas igualmente, y se arriesga la empresa a una sanción (art. 7.5 LISOS)? ¿Se pueden pagar antes de los
> doce meses si ya se ve que no se podrán compensar?
>
> **(f)** ¿Se puede empezar por las horas de menos (un enero flojo) y recuperarlas en verano? Si no se
> recuperan a tiempo, ¿se pierden para la empresa?
>
> **(g)** ¿Se puede aplicar la vía 1 a un trabajador a tiempo parcial, o solo caben las horas complementarias? El
> límite del 30 % (art. 12.5.c ET), ¿se mide por semana, por mes o por año? ¿Y cuándo se entiende que ha llegado a
> la jornada completa (art. 12.4.c): en una semana, en un mes o en el año? Pensamos medir el 30 % por año y la
> jornada completa por mes.
>
> **(h)** ¿Qué dice nuestro convenio de hostelería sobre las tres: otro porcentaje, otro plazo, otro preaviso,
> un tope semanal o un recargo?
>
> **(i)** ¿Son correctos estos supuestos provisionales? En el mes en curso contamos los días trabajados o planificados (el borrador sustituye al cuadrante publicado), descontamos todas las vacaciones al calcular la base del 10 %, compensamos primero las horas de menos y prorrateamos las 80 horas por meses de contrato, incluida la parte proporcional de cada mes incompleto.
>
> **(j)** Cuatro horas extraordinarias de agosto de 2026 siguen pendientes al vencer el plazo el 31 de diciembre.
> ¿Cuentan para 2026 si se compensan con descanso en enero, pero solo para 2027 si se pagan en la nómina de enero?
>
> **(k)** ¿Se prorratean por meses de contrato ambos límites, de horas de más y de menos (91 h desde el 1 de julio), por separado si hay una interrupción?

**What we found on 2026-12-31.** Articles 34 and 35 were read in the
[BOE's consolidated text](https://www.boe.es/buscar/act.php?id=BOE-A-2015-11430).

- Article 35.1 calls extra hours those worked «sobre la duración máxima de la jornada ordinaria de trabajo,
  fijada de acuerdo con el artículo anterior», and article 34.1 sets that maximum at 40 hours a week «de
  promedio en cómputo anual». That supports (a), but neither article says it in so many words.
- The Supreme Court, 414/2026 of 16 April
  ([text](https://www.laboral-social.com/sites/laboral-social.com/files/128-2025-1.pdf)), describes an uneven
  year as working more in some periods and less in others, «compensándolos entre sí dentro de un lapso
  temporal determinado, para no alterar la duración total de la prestación comprometida». The case was about
  something else.
- For (e), the Supreme Court, 25 February 2008, rec. 1058/2007
  ([text](https://www.iustel.com/diario_del_derecho/noticia.asp?ref_iustel=1030565)): a contract ended before
  42 hours could be balanced, and they had to be paid as extra hours. It applied an agreement's own calendar.
  We found no ruling on what happens when the twelve months simply run out. According to a
  [web article](https://peritinformatic.com/blog/bolsa-de-horas/), the Basque high court awarded 291.27 hours
  in July 2023 to somebody whose hours had not been balanced, far more than 80; we have not read that ruling.
  Breaking the limits on extra hours is a serious offence, 751 to 7,500 euros
  ([LISOS](https://www.boe.es/buscar/act.php?id=BOE-A-2000-15060), articles 7.5 and 40.1.b).
- For (b), (c), (d) and (g) we found no ruling and no criterion from the Labour Inspectorate. Web guides,
  most of them by sellers of time-clock software, agree with (a).

### L11. Telling the staff how the rota is planned (added 2026-12-31)

**Why it matters.** Waitron's planner drafts a rota that a manager checks, changes and publishes. Since
5 October 2026 the employer must tell staff in writing when an automatic system helps decide their hours,
with its criteria and rules (Real Decreto 723/2026, article 3.2.k and its fourth final provision, read in
[the BOE](https://www.boe.es/buscar/act.php?id=BOE-A-2026-19200) on 2026-12-31). The restaurant gets a page for that,
"How we plan the rota", with one text for everybody
([design](../superpowers/specs/2026-12-31-rota-planner-design.md), "Telling the staff").

> Este es el texto, con las cifras de un restaurante de ejemplo. Cada restaurante tendrá las suyas.
>
> **(a)** ¿Basta con ese contenido para cumplir el artículo 3.2.k, o falta algo?
>
> **(b)** ¿Hay que entregarlo a cada persona y guardar constancia, o basta con publicarlo en el centro?
>
> **(c)** ¿Hay que decir también que el programa se ejecuta en un servicio externo, aunque no reciba nombres,
> en esta información o en la de protección de datos?
>
> **(d)** ¿Hay que informar antes a la representación de los trabajadores (art. 64.4.d ET)?

The text:

> **Cómo hacemos los turnos**
>
> Un programa nos ayuda a hacer los turnos. Propone un cuadrante, y tu responsable lo revisa, cambia lo que haga falta y lo publica.
>
> **Qué va primero, por orden**
>
> 1. **Que no falte gente.** Normalmente te tocan turnos de tu puesto, y nunca si estás de vacaciones, de baja o de permiso.
> 2. **Las reglas de abajo y cuándo no puedes venir.** Si no hay otra forma de cubrir un turno, puede que no podamos cumplir alguna regla, siempre lo menos posible. Lo último que haríamos es ponerte cuando no puedes venir.
> 3. **Las horas de tu contrato.** Puede que hagas más en semanas de mucho trabajo y menos en las flojas. Si te debemos horas, te las damos libres a tiempo. Si nos debes horas tú, también las ponemos en el cuadrante.
> 4. **Lo que has pedido, y un reparto justo.** Nos repartimos los cierres y los fines de semana: a quien hace más horas le tocan más. Si te gusta hacerlos, te tocan a ti primero. Y si se puede, mantienes tus días de siempre.
> 5. **El coste.** Si dos cuadrantes son igual de buenos para el equipo, nos quedamos con el más barato. Tu responsable también puede elegir uno más barato, aunque respete menos lo que habéis pedido o el reparto sea menos justo, pero no uno que incumpla más reglas.
>
> Tu responsable puede decidir otra cosa en un cuadrante concreto, por ejemplo darle el día libre a alguien aunque falte una persona.
>
> **Qué sabe de ti el programa**
>
> - Tu puesto, las horas de tu contrato y lo que cuestan.
> - Los días que no vienes, pero no si es por vacaciones, baja o permiso.
> - Cuándo no puedes venir, cuándo prefieres no venir y cuándo te gusta trabajar, y tus días de siempre.
> - Las horas de más que llevas, y las que te debemos o nos debes.
> - Los cierres y fines de semana que has hecho en las últimas ocho semanas.
>
> Si en tu contrato pone algo distinto a las reglas de abajo, vale lo de tu contrato.
>
> **Las reglas: cocina, jornada completa**
>
> - Trabajas 9 horas al día como mucho.
> - Entre un día y el siguiente descansas al menos 12 horas.
> - Cada semana libras un día y medio seguido.
> - Las primeras 182 horas de más del año te las devolvemos en tiempo libre, en los 12 meses siguientes.
> - Procuramos que no pases de 182. Las que pasen de ahí te las devolvemos en los 4 meses siguientes.
> - En vez de tiempo libre, podemos acordar contigo pagarte hasta 80 horas de más al año.
>
> **Las reglas: cocina, tiempo parcial**
>
> - Trabajas 9 horas al día como mucho.
> - Entre un día y el siguiente descansas al menos 12 horas.
> - Cada semana libras un día y medio seguido.
> - No haces más horas a la semana que las de tu contrato, salvo que el contrato lo permita.
> - En todo el año haces, como mucho, un 30 % más que las horas de tu contrato.
> - Las horas de más te las pagamos.
>
> **Las reglas: camareros, jornada completa**
>
> - Trabajas 9 horas al día como mucho.
> - Entre un día y el siguiente descansas al menos 12 horas.
> - Cada semana libras un día y medio seguido.
> - Las primeras 182 horas de más del año te las devolvemos en tiempo libre, en los 12 meses siguientes.
> - Procuramos que no pases de 182. Las que pasen de ahí te las pagamos, o te las devolvemos en los 4 meses siguientes.
> - En vez de tiempo libre, podemos acordar contigo pagarte hasta 80 horas de más al año.
>
> **Las reglas: camareros, tiempo parcial**
>
> - Trabajas 9 horas al día como mucho.
> - Entre un día y el siguiente descansas al menos 12 horas.
> - Cada semana libras un día y medio seguido.
> - No haces más horas a la semana que las de tu contrato, salvo que el contrato lo permita.
> - En todo el año haces, como mucho, un 30 % más que las horas de tu contrato.
> - Las horas de más te las pagamos, o te las devolvemos en tiempo libre en los 4 meses siguientes.

---

## BEFORE D3 (payroll export) — the one build dependency

### L4. Which payroll package does the gestoría use, and its import layout?

**Why it matters.** Payroll, cotizaciones and filings (RNT/RLC via SILTRA / Sistema RED, modelos 111
and 190) are the gestoría's, not ours. Our system is the authoritative source of hours / shifts /
overtime / absences and **exports** to them; it computes no cotización and files nothing. **This single
fact fixes the D3 export format**, and D3 is deliberately deferred until we have it — building an
export against a guessed layout is wasted work.

> La nómina, las cotizaciones a la Seguridad Social y las presentaciones (RNT/RLC por SILTRA/Sistema
> RED, modelos 111 y 190) las lleva la gestoría / el graduado social, no nuestro sistema. Nuestro
> sistema es la fuente de horas, turnos, horas extra y ausencias, y se las EXPORTA.
>
> **(a)** ¿Qué paquete de nómina utiliza la gestoría (a3nom, Sage, ContaPlus u otro), y cuál es su
> formato de importación preferido (CSV/Excel, o un layout concreto)?
>
> **(b)** ¿Qué datos, y con qué periodicidad, necesita recibir de nosotros por periodo de nómina para
> procesar las nóminas sin recaptura manual?

### L5. Finiquito — what data does the gestoría need at termination?

**Why it matters.** At the end of a labour relationship we want to hand the gestoría the finiquito data
(art. 49.2 ET): accrued-and-untaken vacaciones, the proportional part of pagas extraordinarias, and any
pending hours. We hold the hours and absences; we need to know exactly what fields, in what shape.

> Al finalizar una relación laboral queremos entregar a la gestoría los datos para el finiquito (art.
> 49.2 ET): vacaciones devengadas y no disfrutadas, parte proporcional de las pagas extraordinarias y
> horas pendientes.
>
> ¿Qué datos exactos necesita la gestoría para calcular el finiquito, y en qué formato?

---

## FISCAL–LABORAL BOUNDARY

### L6. Card-collected tips — booked income, and *retención* on the nómina?

> **Corrected and extended 2026-10-18 (A793).** Parts (c)–(g) are new. The context below and the
> Spanish introduction were rewritten, because the earlier text overstated V3095-17. It said the
> ruling's "own reasoning is that when the house collects tips into a *tronco* and redistributes them,
> they are an *ingreso contable* that integrates into the base of the Impuesto sobre Sociedades". The
> ruling's text makes that conditional, «en la medida en que las propinas recibidas por la entidad
> consultante tenga la consideración de ingreso contable», and the accounting rule it then cites is
> the casinos' own: «La Orden de 23 de junio de 1978 por la que se aprueban las normas de Adaptación
> del Plan General de Contabilidad para los Casinos de Juego». The request put the casino gambling
> tax as its only direct question; the DGT also answered on corporate tax, income tax, VAT and the gaming activities tax because
> the request discussed them. The ruling does not mention cards. Its income-tax half (tips are
> employment income, «las propinas estarán sujetas a retención») is in its text and stands; the
> on-point authorities for a restaurant's card tips are now cited instead. Receipts, with every quote
> checked against the downloaded ruling:
> [research/2026-10-18-a793-tips.md](research/2026-10-18-a793-tips.md) §§3–5. Part (b) is unchanged;
> part (a) now asks only the payroll part.

**Why it matters.** The VAT side is settled: a voluntary tip is outside the VAT base and so outside
the invoice's total (DGT 2174-03; V2182-23 and V5110-26 for tips collected electronically;
[verifactu-findings.md](verifactu-findings.md) §11); no ruling read distinguishes cash from card.
Income tax is settled in principle: tips are the employee's employment income (V2236-13, binding),
and when the employer pays card tips out to staff it must withhold income tax on them,
worked out together with the rest of their pay (1866-03, a general ruling on exactly that case;
income-tax regulation, RIRPF, art. 76.1.3.º, which requires withholding «Cuando satisfagan a su
personal cantidades desembolsadas por terceros en concepto de propina», that is, when the employer
pays its staff amounts that third parties gave as a tip). A tip taken through the **card
terminal** passes through the business's bank account; cash handed straight to a waiter does not.
How the venue books card tips, and whether it owes corporate tax on any share it keeps, is the
*asesor fiscal*'s and the accountant's question, now
[asesor-questions.md Q49](asesor-questions.md#q49-card-tips-in-the-venues-books--income-or-money-owed-to-staff-added-2026-10-18).
This does **not** touch the invoice or the huella; it is a payroll duty, and the parts below are for
the payroll adviser:

- **(c) Social Security.** The contribution base is total pay "by reason of the work", and the list
  of exclusions (LGSS art. 147.2) is closed and does not mention tips. The Supreme Court (STS
  635/2021, read through a publisher's copy, not the court's database) calls tips outside salary,
  and says their status as a working condition «nada tiene que ver con su naturaleza, con su
  eventual tributación…» (has nothing to do with their nature or possible taxation). No Social
  Security guidance found mentions tips. This decides whether payroll adds contributions on
  shared-out tips.
- **(d) Withholding on cash handed straight to the waiter.** 2174-03 says the restaurant must
  withhold on the tips its workers receive, without separating cash; art. 76.1.3.º speaks of amounts
  the employer pays. No source settles it.
- **(e) How card tips are shared when nothing has been agreed.** A Madrid High Court ruling (TSJ
  Madrid, 31/05/2023, read only through a law professor's blog) held that card tips the business
  collects must, without a lawful agreement with the works council, be shared equally among all
  staff who take part in the food service (in that case, a hotel department that included the
  kitchen). The design's default sharing rule depends on this.
- **(f) Reporting.** LGSS art. 147.3 requires every pay item to be reported to the Social Security
  treasury (TGSS), counted or not. Payroll needs to know how tips are reported.
- **(g) Cash tips left in the till and shared out at the close.** The A793 design must choose whether
  that cash goes through payroll. Our reading is that the employer then pays it to its staff, in
  art. 76.1.3.º's words; no source addresses it.
- **(h) Card tips paid out in cash (added 2027-01-01, A2783).** Many restaurants take the day's card
  tips out of the cash drawer and put them in the staff's jar, instead of paying them with the wages.
  Waitron will record each such payout. We have not looked for a source on whether paying in cash
  changes the withholding, the contributions or the reporting in (a), (c) and (f).

> Las propinas voluntarias quedan fuera de la base imponible del IVA y, por tanto, del importe total
> de la factura (DGT 2174-03, V2182-23 y V5110-26). Constituyen rendimientos del trabajo del
> empleado (V2236-13) y, cuando el empleador reparte entre su personal las propinas cobradas por datáfono, debe calcular la
> retención junto con las restantes retribuciones (consulta 1866-03; el art. 76.1.3.º RIRPF obliga
> a retener «Cuando satisfagan a su personal cantidades desembolsadas por terceros en concepto de
> propina»). La propina cobrada por datáfono —a diferencia del efectivo entregado directamente al
> camarero— pasa por la cuenta bancaria del negocio. La contabilización y el Impuesto sobre
> Sociedades los planteamos por separado al asesor fiscal.
>
> **(a)** ¿Deben las propinas cobradas por datáfono pasar por la nómina de los empleados con su
> retención, mientras que las entregadas en efectivo directamente al trabajador no? (La
> contabilización se pregunta en Q49.)
>
> **(b)** ¿Cómo se articula, a efectos de nómina y retención, la redistribución del tronco de propinas?
>
> **(c)** ¿Las propinas cobradas por datáfono y repartidas en nómina forman parte de la base de
> cotización (el art. 147.2 LGSS no las excluye; la STS 635/2021 (leída a través de la copia de un
> editor, no de la base de datos del tribunal) las considera extrasalariales)? ¿Y las entregadas en
> efectivo directamente al trabajador?
>
> **(d)** ¿Debemos practicar retención sobre las propinas en efectivo que el cliente da al camarero
> sin pasar por la caja? La consulta 2174-03 no distingue; el art. 76.1.3.º RIRPF obliga a retener
> «Cuando satisfagan a su personal cantidades desembolsadas por terceros en concepto de propina», y
> esas propinas no pasan por la empresa.
>
> **(e)** A falta de acuerdo del comité de empresa o de regla en nuestro convenio provincial,
> ¿debemos repartir las propinas de tarjeta a partes iguales entre todo el personal que interviene en
> el servicio de restauración (en ese caso, un departamento que incluía la cocina), como resolvió el
> TSJ de Madrid el 31/05/2023 (según la cita de un blog)?
>
> **(f)** ¿Cómo comunicamos a la TGSS las propinas abonadas en nómina, dado el art. 147.3 LGSS?
>
> **(g)** Si las propinas en efectivo que entran en la caja (el cliente deja el cambio) se reparten al
> cierre del día en efectivo, ¿debe el reparto pasar igualmente por nómina con su retención, por ser
> cantidades que el empleador paga a su personal (art. 76.1.3.º RIRPF)?
>
> **(h)** Si las propinas cobradas por datáfono se pagan a los trabajadores en efectivo, sacando el
> dinero de la caja al cierre en lugar de abonarlas con la nómina, ¿cambia algo en la retención, la
> cotización o la comunicación a la TGSS?

---

## REFERENCE — gestoría territory, confirm current figures

### L7. LISOS cuantías and Seguridad Social rates

**Why it matters.** Not build-gating, but two figures worth pinning: the penalty band we surface in
warnings, and any hospitality-sector cotización specifics we should be aware of even though the
gestoría computes them.

> **(a)** ¿Cuáles son las cuantías vigentes de la sanción por incumplimiento del registro de jornada
> (infracción grave, art. 7.5 LISOS, banda 751–7.500 €)?
>
> **(b)** ¿Hay tipos, tramos o bonificaciones de cotización a la Seguridad Social del sector hostelería
> que convenga tener presentes, aunque el cálculo lo realice la gestoría?

---

## Notes for the conversation

- **Nothing here blocks the build.** D1 (registro floor) and D2 (scheduling) are live; D3 (payroll
  export) is deliberately deferred until **L4** answers. Build anyway if the engagement slips.
- **L1 and L4 are the two that matter most** — L1 because the legal target may have moved since
  2026-07-22, L4 because it is the only genuine build dependency here.
- **We build to the digital / interoperable / immutable target already** (workforce spec §2.3), so if
  the RD published close to that shape, L1 is a confirmation rather than rework.
- **We do not compute cotizaciones or file anything** — say so, so the advisor scopes their answer to
  what we export rather than what they file.
- **Ask what they will put in writing.** As with the fiscal list: a view they won't commit to in an
  email is one we should not build a payroll export against.
