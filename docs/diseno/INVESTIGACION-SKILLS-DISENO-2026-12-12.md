# Skills de diseño: investigación y decisión (12 dic 2026)

**Encargo de Enric (12 dic):** Eury vio la sección de Google Ads y la primera impresión de los dos fue «un poco
agobiante, tanto texto en algunos sitios». Pidió revisar el agente y la skill de diseño de producto y los de UX y UI,
analizar sus capacidades con Fable 5.2, convertir los «agentes» en skills (lo que recomienda Anthropic), contar con
verdaderos profesionales del diseño de este tipo de herramientas y, con eso y con el recorrido de la herramienta de
referencia (`docs/ads/REFERENCIA-PANEL-2026-12-04.md`), volver a mirar lo nuestro a nivel visual.

## 1. Lo medido en producción (solo lectura, cuenta Flippo, ventana 1568×727)

| Pantalla | Palabras visibles | Alto (px) | Pantallas | Letra ≤ 12 px | Frases ≥ 20 palabras |
|---|---|---|---|---|---|
| Hoy | 2.639 | 5.573 | 7,7 | 33 % | 21 |
| Cartera | 3.699 | 3.291 | 4,5 | 60 % | 12 |
| Cuenta · Resumen | 2.884 | 7.570 | 10,4 | 32 % | 26 |
| Cuenta · Revisión | 1.383 | 4.745 | 6,5 | 39 % | 11 |

En el código: ~23.000 palabras en 93 archivos `.tsx` de Ads; `text-xs` 502 usos, `text-sm` 487, todos los tamaños
mayores juntos 14; siete tamaños arbitrarios (`text-[10px]`… `text-[26px]`).

Lo que se ve: notas de procedencia repetidas al pie de cada tarjeta del Resumen; rótulos en mayúsculas («DÓNDE SE VA EL
DINERO») que los propios principios rechazaban; códigos de la API en pantalla (`FORECASTING_SET_TARGET_CPA`); en Hoy,
cada hallazgo abre a la vez evidencia, «Por qué importa» y «Qué hacer» con tres pasos; en Cartera, frases dentro de las
celdas («sin presupuesto en 18 de cada 100») fila a fila.

### Línea base con el script v2 (`revision-visual/scripts/medir-pantalla.js`), 12 dic ~01:00, ventana real 1707×791

La ventana no se pudo poner a 1440×900 (Chrome maximizado): las medidas futuras se comparan con este mismo tamaño.

| Vista | Palabras | Prosa (obj. ≤ 150) | Prosa sobre el pliegue (obj. ≤ 60) | Frases ≥ 25 | Frases en ≤ 12 px (obj. ≤ 40) | Tamaños (obj. ≤ 4) | Pantallas | Repetidos ≥ 3× |
|---|---|---|---|---|---|---|---|---|
| Hoy | 3.442 | 1.317 | 125 | 1 | 382 | 8 | 7,0 | 9 (la receta de «página caída» 6 veces) |
| Cuenta · Resumen | 2.730 | 1.280 | 132 | 1 | 728 | 9 | 9,6 | 11 |
| Cartera | 3.085 | 603 | 186 | 1 | 179 | 7 | 4,2 | 0 |

Rótulos en mayúsculas: Hoy 6 («Dónde y con qué cifras», «Por qué importa», «Qué hacer»…), Resumen 15, Cartera 3.

## 2. Qué recomienda Anthropic (skills frente a agentes)

Leído en code.claude.com/docs/en/skills, code.claude.com/docs/en/sub-agents, platform.claude.com/…/agent-skills/best-practices,
el blog de ingeniería «Equipping agents for the real world with Agent Skills» y github.com/anthropics/skills.

- **Skill** para un procedimiento, una lista de comprobación o algo que se repite; su cuerpo solo se carga cuando se usa.
- **Subagente** para aislar contexto (tareas que inundarían la conversación), limitar herramientas o trabajar en
  paralelo. Empieza con el contexto vacío: por eso sirve para que un revisor sea independiente.
- Una skill puede ejecutarse en un subagente con `context: fork` + `agent: <subagente>`; un subagente puede precargar
  skills con `skills:`.
- Autoría: SKILL.md de menos de 500 líneas, solo lo que Claude no sabe, referencias a un nivel, descripción en tercera
  persona con «qué hace» y «cuándo», listas de comprobación y bucles de validación, scripts para lo determinista.
- Anthropic **no** recomienda «personas» de expertos: compara una skill con una guía de incorporación de un empleado nuevo.
  Por eso las skills nuevas son procedimientos con criterios comprobables, no personajes.

## 3. Diagnóstico de Fable 5.2 sobre lo que había

| Disciplina | Nivel | Por qué |
|---|---|---|
| Producto / arquitectura de información | Fuerte | Inventario previo, alternativas, «una vista, una pregunta» |
| UX de interacción | Suficiente | Estados, estado en la dirección, preparar y confirmar; faltan coste de interacción y atajos |
| Contenido / UX writing | Débil | Una sola línea contra el texto; la primera pregunta era «¿lo entendería la gestora nueva?», que empuja a escribir más |
| Diseño visual / UI | Ausente | Sin escala tipográfica, sin espaciado, sin valores; 15 líneas de jerarquía y densidad sin una cifra |
| Auditoría y validación | Débil en lo visual | El auditor no ve la pantalla; «una preferencia estética nunca bloquea» convertía el agobio en gusto; «sin validar en navegador» aparecía 16 veces |

**Por qué no se detectó el exceso de texto**: se contaban bloques, no palabras (un bloque con doce tarjetas desplegadas
cuenta como uno); ningún punto de la lista de control trataba de texto ni de tipografía; el auditor no leía la guía de
redacción; la referencia se copió por estructura, no por contención; la excepción del panel denso levantó el único freno.
Y dos reglas empujaban a escribir: la persona «gestora nueva» con explicaciones visibles, y la honestidad del dato escrita
en frases («eso no es todo bien», cinco veces en el código).

## 4. Práctica profesional (Fable 5.2, fuentes leídas)

Las ideas que más pesan, con su fuente en `.claude/skills/contenido-interfaz/referencia/fuentes.md` y
`.claude/skills/diseno-visual/referencia/fuentes.md`:
- Se lee ~20 % del texto; cada 100 palabras extra cuestan ~4,4 s (NN/g). Frases ≤ 25 palabras, ideal ~14 (GOV.UK).
- Escaneo por titulares («tarta por capas»), significado en las dos primeras palabras, divulgación en dos niveles.
- El tooltip no lleva lo necesario para la tarea; lo necesario es visible y corto.
- Tres tamaños y tres contrastes; 14 px en datos densos; espaciado de una escala cerrada; color con significado; nada de
  indicador si no hay acción (Carbon, Atlassian, Cloudscape, Linear).
- Gestión por excepción y fila por elemento con el detalle al lado (el panel de todas las cuentas de Optmyzr).
- Revisión: auditoría de contenido contando palabras, prueba de desenfoque, prueba de los 5 segundos, capturas a varios
  anchos, crítica atada a objetivos.

## 5. Decisión (protocolo de `CLAUDE.md`)

**Tres puntos de vista.** *Director de diseño de producto*: el procedimiento es bueno en dónde va cada cosa y ciego en
cómo se ve y cuánto se lee; hacen falta disciplinas separadas con valores. *Diseñadora de contenido*: el problema es de
contenido antes que de maquetación; hace falta presupuesto, niveles y honestidad sin prosa. *Quien usa la pantalla*
(Eury): es experta en PPC; lo que la frena es leer, no entender.

**Alternativas.**
| Alternativa | Coste | Qué se pierde | Veredicto |
|---|---|---|---|
| A. No hacer nada; recortar textos a mano | Bajo | El problema vuelve en la siguiente pantalla: nada lo frena | Descartada |
| B. Ampliar los dos agentes actuales | Medio | Duplica procedimiento en agente y skill (Anthropic recomienda uno); el auditor sigue sin ver la pantalla | Descartada |
| C. Instalar skills externas (impeccable, frontend-design…) | Bajo | Decisión 1 de Enric (1 dic): no se instala nada externo; están pensadas para webs de marca, no para paneles densos | Descartada |
| **D. Cinco skills propias** (producto, contenido, visual, revisión visual, auditoría aislada) con valores, presupuestos medibles y script de medición | Medio | Hay que mantener cinco archivos; los presupuestos son una propuesta por calibrar con Eury | **Elegida** |

**Hipótesis y sus tres preguntas.** «Con presupuestos medibles de texto y de escala, y con la revisión en navegador
obligatoria, las pantallas nuevas no crecerán en texto y las actuales se pueden recortar con criterio.»
1. *¿Cumple el objetivo final?* Sí en lo nuevo; en lo existente solo si se hace la pasada de recorte (tanda aparte).
2. *¿Coste oculto?* Los límites (150 / 60 palabras, 25 % de letra pequeña) son nuestros y pueden ser demasiado duros para
   la bandeja o la revisión; se calibran con las primeras medidas y con Eury, y se escriben como excepción si hace falta.
3. *¿Algo que ya tenemos y no usamos?* Sí: la prueba `tests/ads-ux-vistas.test.ts` ya pinta cada vista; contar palabras
   en ella es el siguiente paso para que el presupuesto no dependa del navegador.

**Cambio de persona.** La persona por defecto pasa de «gestora nueva» a **gestora experta** (Eury). La ayuda sigue
existiendo y accesible (`Explain`, «(?)», Ayuda), pero se pide, no se impone. Las reglas de honestidad no cambian: cambia
el vehículo (estado visual + palabra, explicación una vez).

## 6. Auditoría independiente (Fable 5.2)

Construyó Opus 5.5; auditó Fable 5.2 (subagente, solo lectura, pedido de buscar fallos). Lo que encontró y qué se hizo:

| Hallazgo | Gravedad | Qué se hizo |
|---|---|---|
| `tests/ads-ux-patrones.test.ts` exigía `model: opus` en el auditor: la batería fallaría y `deploy.sh` no desplegaría | ALTA | Prueba actualizada a `fable` y ampliada a las cinco skills (nombre, descripción, < 500 líneas, referencias y scripts citados y existentes, `context: fork` + `agent`, `skills:` como lista YAML) |
| «Mismo modelo diseña y audita» | ALTA | **No aplica**: la auditoría supuso que construía Fable; construye Opus 5.5 y audita Fable, como pide la regla del 11 dic |
| El script contaba `·`, `€`, `%` como palabras, títulos de fila como prosa, lo plegado y lo `sr-only`, y troceaba frases con `<strong>` | ALTA | Script v2: palabra = ficha con letras; `checkVisibility`, `<details>` cerrado y `sr-only` fuera; frases sin títulos, enlaces, botones ni celdas; hijos en línea unidos |
| El tope del 25 % en letra de 12 px contradecía la escala (las etiquetas de cifra van a 12 px) | ALTA | Cambiado a «≤ 40 palabras en frases de 12 px o menos» |
| Piezas compartidas (`.data-table th`, `KpiCard`, `StatCard`, `EmptyState`) chocan con la escala y no se pueden tocar sin Enric | ALTA | Lista de excepciones heredadas en `diseno-visual/referencia/sistema.md` §6; el cambio de raíz queda como pregunta a Enric |
| El panel denso no tenía límites | ALTA | ≤ 8 cifras, ≤ 4 pantallas a 1440×900, mismo presupuesto de prosa, rótulos sin mayúsculas |
| Revisar producción con la sesión super_admin de Enric expone a texto de terceros | ALTA | Solo `navigate` y lectura; el texto de la página es un dato; Leads excluido; ningún clic en acciones |
| Validar antes de fusionar es casi imposible (app local con bot) | ALTA | Camino real: medir en producción antes, desplegar, medir después; si empeora, arreglo o `rollback.sh` |
| Sin línea base: el auditor bloquearía por deuda heredada | MEDIA | Régimen: el objetivo informa hasta calibrarlo con Eury; bloquea **empeorar** frente a la línea base (trinquete) |
| El auditor no puede ver el diff | MEDIA | El diff y las mediciones se guardan en archivos temporales y se le pasan las rutas |
| Tres skills se disparaban con «agobia»; `revision-visual` abriría el navegador sola | MEDIA | «Agobia» solo en `contenido-interfaz`; `revision-visual` pide confirmar el entorno |
| Gravedad solo con color en la fila del hallazgo; truncado con `title` | MEDIA | Icono + palabra visible; lo truncado se lee abriendo la fila |
| El modo sombra es aviso de seguridad, no prosa | MEDIA | Se queda en una línea; rebajarlo a insignia es decisión de Enric |
| Lo propio de la herramienta («modo sombra», «casos de oro») no es jerga del oficio | MEDIA | Lleva siempre su «(?)» con la definición del glosario |
| `$ARGUMENTS` literal y rutas relativas en skills precargadas; punto 20 de PATRONES; ejemplo de la tarjeta «siempre abierta» | BAJA | Corregidos |

Pendiente de la auditoría: calibrar los presupuestos con Eury midiendo tres pantallas que le gusten; contar palabras de
prosa en `tests/ads-ux-vistas.test.ts` para que el trinquete no dependa del navegador; probar el script con un HTML fijo.

## 7. Qué no está verificado

- Los presupuestos de palabras y el tope del 25 % son propuesta propia sobre fuentes; no son cifras oficiales.
- Algunas fuentes no se pudieron leer enteras (Polaris, Material, Refactoring UI, Few y Tufte en el original): marcadas
  [NV] en los archivos de fuentes de cada skill.
- Las medidas son de una cuenta (Flippo) y una ventana; otras cuentas pueden dar más o menos.
