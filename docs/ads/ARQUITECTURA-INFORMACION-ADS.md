# Arquitectura de información · Google Ads

**Documento vivo.** Dónde va cada cosa en el módulo Google Ads: el mapa de navegación vigente y el registro de decisiones.
Creado el 1 dic 2026 (Product Architect, fase A) a partir de la auditoría `docs/ads/AUDITORIA-UX-2026-12-01.md` (R4) y del
informe `docs/ads/INFORME-FASE1-PRODUCT-ARCHITECT.md`. Código de referencia: `main` en `2c3d0aca`.

## Gobierno de este documento

| | |
|---|---|
| **Es fuente de verdad de** | Dónde va cada función (página, pestaña, sección) y por qué. Para quién es cada pantalla: `PRODUCTO-ADS.md`. Cómo se construye: `PATRONES-UI-ADS.md` |
| **Manda sobre él** | El código. La tabla de rutas se comprueba contra `app/(dashboard)/dashboard/ads/**/page.tsx` y `ads-tabs.tsx` con `tests/ads-ux-navegacion.test.ts`: si no coinciden, la prueba falla y no se despliega |
| **Lo actualiza** | Quien construye (la sesión que ejecuta), en el mismo commit que cambia la navegación. El agente `arquitecto-producto` propone el texto; no lo edita (solo lee) |
| **Cuándo** | En cada cambio medio o mayor de pantallas de Ads, y siempre que se añada, quite o mueva una ruta |
| **Contradicciones** | Manda el código; después, el documento más reciente; el antiguo se marca como superado |
| **Registrar una decisión** | Fila nueva en el registro (§5) con identificador `AI-NN`, fecha, decisión, motivo, quién aprobó y estado `vigente` |
| **Retirar una decisión** | No se borra: estado `retirada el AAAA-MM-DD`, con el motivo y, si la sustituye otra, su identificador |

## 1. Estructura en una frase

Una entrada propia en la columna global (**Google Ads**, `components/app-shell/nav.ts`) con nueve secciones y, dentro de una
cuenta, once pestañas en el contenido (`_navigation/`). No hay menú lateral ni tema propios (AI-13). **Todo cuelga de la cuenta**: campaña, landing, anuncio y
palabra clave no tienen pantalla propia; aparecen como secciones o como hallazgos (decisión AI-03).

## 2. Mapa de rutas (comprobado por prueba)

Una fila por `page.tsx`. **Tipo:** `pestaña` (raíz de una pestaña del módulo), `sub-pestaña` (pestaña de la cuenta),
`hija` (pantalla que cuelga de una pestaña sin serlo), `redirección`. **Pestaña marcada:** la que se ilumina al estar en
esa ruta (pestaña del módulo y, en una cuenta, `›` sub-pestaña). Si cambias esta tabla, respeta el formato: la prueba lee
la primera, segunda y tercera columna.

<!-- mapa-rutas:inicio -->
| Ruta | Tipo | Entrada marcada | Para quién | Pregunta que responde |
|---|---|---|---|---|
| `/dashboard/ads` | menú | Mi día | gestora, dueño | ¿Qué hago hoy, en qué orden y con qué pruebas? |
| `/dashboard/ads/cambios` | menú | Cambios por revisar | gestora | ¿Estos cambios que no hicimos nosotros estaban previstos? |
| `/dashboard/ads/cuentas` | menú | Todas las cuentas | gestora, dueño | ¿Qué cuenta necesita trabajo? |
| `/dashboard/ads/busquedas` | menú | Búsquedas | gestora | ¿Qué familias de búsquedas decido en toda la cartera? |
| `/dashboard/ads/medicion` | menú | Medición | gestora | ¿En qué cuentas me puedo fiar de los resultados? |
| `/dashboard/ads/practicar` | menú | Practicar y mi progreso | gestora | ¿Qué practico y qué puedo hacer ya sola? |
| `/dashboard/ads/equipo` | menú | Equipo y avisos | admin | ¿Aciertan los avisos y quién necesita ayuda? |
| `/dashboard/ads/alta` | menú | Añadir una cuenta | admin | ¿Qué falta para empezar a vigilar una cuenta? |
| `/dashboard/ads/ajustes` | menú | Ajustes | admin | Conexión, descarga, cuentas, umbrales, escrituras y casos de oro |
| `/dashboard/ads/cuentas/[accountId]` | menú de cuenta | Resumen | gestora | ¿Cómo va esta cuenta y qué es lo primero? |
| `/dashboard/ads/cuentas/[accountId]/tareas` | menú de cuenta | Qué hacer | gestora | ¿Qué tareas tiene esta cuenta? |
| `/dashboard/ads/cuentas/[accountId]/porque` | menú de cuenta | Por qué cambian los resultados | gestora, dueño | ¿Qué ha movido los resultados y dónde miro? |
| `/dashboard/ads/cuentas/[accountId]/campanas` | menú de cuenta | Campañas | gestora | ¿Qué campaña rinde y cuál no? |
| `/dashboard/ads/cuentas/[accountId]/busquedas` | menú de cuenta | Búsquedas | gestora | ¿Qué búsquedas excluyo y con qué pruebas? |
| `/dashboard/ads/cuentas/[accountId]/mes` | menú de cuenta | Mes y presupuesto | gestora | ¿Cómo va a acabar el mes? |
| `/dashboard/ads/cuentas/[accountId]/informe` | menú de cuenta | Informe al cliente | gestora | ¿Qué le cuento al cliente? |
| `/dashboard/ads/cuentas/[accountId]/revision` | menú de cuenta | Revisión quincenal | gestora | ¿Qué repaso y cómo cierro la revisión? |
| `/dashboard/ads/cuentas/[accountId]/objetivo` | menú de cuenta | Objetivo | gestora, admin | ¿Cuánto puede costar cada resultado? |
| `/dashboard/ads/cuentas/[accountId]/tecnicas` | menú de cuenta | Técnicas y ensayos | admin | ¿Qué técnicas y pruebas hay en marcha? |
| `/dashboard/ads/cuentas/[accountId]/integraciones` | menú de cuenta | Integraciones | admin | ¿Qué formularios de GoHighLevel corresponden a esta cuenta? |
| `/dashboard/ads/hallazgos` | hija | Mi día | dueño | ¿El diagnóstico de caídas acierta lo bastante para encenderlo? (se titula «Diagnóstico de caídas: en pruebas»; ver P4) |
| `/dashboard/ads/hallazgos/[findingId]` | hija | Mi día | gestora | ¿Por qué pasa, qué se descartó, qué no se pudo mirar? |
| `/dashboard/ads/cartera` | anterior | Todas las cuentas | gestora, dueño | ¿Cómo va cada cuenta de un vistazo y cuál abro primero? |
| `/dashboard/ads/cuentas/[accountId]/optimizacion` | anterior | Qué hacer | gestora | ¿Qué oportunidades propias hay, qué técnicas puedo revisar y cómo evolucionan los cambios? |
| `/dashboard/ads/cuentas/[accountId]/rendimiento` | anterior | Campañas | gestora | ¿Qué campaña, grupo, palabra clave o anuncio rinde y cuál no? (E7 del rediseño: la mesa de trabajo) |
| `/dashboard/ads/cuentas/[accountId]/datos` | anterior | Por qué cambian los resultados | gestora | ¿Es verdad lo que dice el hallazgo? ¿Qué pasó tal día? |
| `/dashboard/ads/cuentas/[accountId]/terminos` | anterior | Búsquedas | gestora | ¿Qué búsquedas excluyo esta semana? (3 vistas: §2 bis) |
| `/dashboard/ads/cuentas/[accountId]/planificacion` | anterior | Técnicas y ensayos | gestora, dueño | ¿Dónde hay margen y qué le argumento al cliente? (5 vistas: §2 bis) |
| `/dashboard/ads/cuentas/[accountId]/acuerdo` | anterior | Objetivo | dueño, gestora | ¿Cuál es el CPL máximo y el presupuesto pactados? |
| `/dashboard/ads/leads` | anterior | Medición | gestora, admin | ¿Qué contactos acaban siendo clientes? ¿Se pierde el identificador de clic? |
| `/dashboard/ads/leads/[clientId]` | hija | Medición | gestora, admin | Leads, listas y calidad de un cliente |
| `/dashboard/ads/leads/guia` | hija | Medición | gestora | Cómo instalar y comprobar la captura del identificador de clic |
| `/dashboard/ads/aprendizaje` | anterior | Equipo y avisos | dueño | ¿Qué avisos sirven y qué acciones funcionaron? |
| `/dashboard/ads/ajustes/conexion` | hija | Ajustes | super_admin | Conectar con Google (OAuth) y elegir cuentas |
| `/dashboard/ads/ajustes/avisos` | hija | Ajustes | admin | Quién recibe cada aviso, por qué canal, y las tareas |
| `/dashboard/ads/ajustes/previa` | hija | Ajustes | admin | Qué avisos habrían salido (puerta del interruptor) |
| `/dashboard/ads/ajustes/dia-cero` | hija | Ajustes | admin | Lista del día de la primera cuenta real |
| `/dashboard/ads/ajustes/cuentas` | hija | Ajustes | admin | ¿Qué le falta a cada cuenta para empezar a vigilarla, y cómo lo completo de una vez? (alta en bloque; AI-09) |
<!-- mapa-rutas:fin -->

## 2 bis. Vistas dentro de una pantalla (`?vista=`) y cabecera de la cuenta (piloto, 1 dic 2026)

Regla PA-PRES-01 («una vista, una pregunta»; `PATRONES-UI-ADS.md` §5). Las vistas se declaran en `lib/ads/vistas.ts` (la prueba
`tests/ads-ux-vistas.test.ts` exige su pregunta); la primera de cada lista es la de por defecto y no lleva `vista=` en la
dirección. Un valor desconocido, o `tecnico` sin ser admin, cae en la de por defecto. «Solo lo mío» (`mio=1`) y «Desplegar
todas» (`detalle=1`) viajan con las pestañas de vista. **Sin validar en navegador** (N1-N15 pendientes).

| Pantalla | Vista | Pregunta | Bloques |
|---|---|---|---|
| Mi día (antes Hoy) | sin vistas desde Ads v2 (23 dic) | ¿Qué hago ahora? | Una línea con la lectura de hoy · avisos · «Empieza por aquí» · En duda. Las direcciones con `?vista=` llevan a su pantalla nueva |
| Cuenta · Resumen | sin vistas desde Ads v2 (23 dic) | ¿Cómo va y qué toca? | Veredicto (o «Poniendo al día la cuenta») · cifras · tareas · de dónde vienen · «Aún no cuentan», mes, revisión y medición |
| Cuenta · Términos | `lote` (por defecto) | ¿Qué búsquedas excluyo esta semana y cómo llegan a Google Ads? | Propuestas por motivo · Lista para pegar · Aplicar en Google Ads · Sin propuesta |
| Cuenta · Términos | `explorar` | ¿Qué patrones hay en las búsquedas que la regla no propone? | Fragmentos (+ enlace a Rendimiento → Términos de búsqueda) |
| Cuenta · Términos | `listas` | ¿Qué sabe la herramienta de esta cuenta y de cuándo es el lote? | Listas de la cuenta · Estado del lote (abierto) |
| Cuenta · Mes e informe | `cierre` (por defecto) | ¿Cómo cerró el mes frente a lo pactado y qué presupuesto propongo? | Cifras · Cierre de mes · Previsión y su error |
| Cuenta · Mes e informe | `informe` | ¿Qué le cuento al cliente y en qué me apoyo? | Informe · Ficha de reunión · Qué hicimos · De dónde vienen los leads |
| Cuenta · Planificación | `margen` (por defecto) | ¿Dónde hay margen y se puede escalar? | Cifras · Semáforo · Escenarios · «5 · margen» · «Planificación» |
| Cuenta · Planificación | `dinero` | ¿Dónde se va el dinero sin resultado y qué anuncios flojean? | «4 · dinero» · «Anuncios y recursos» (+ enlace a Rendimiento → Palabras clave) |
| Cuenta · Planificación | `cliente` | ¿Qué le argumento al cliente y qué espero de terceros? | «6 · terceros» · Revisión trimestral |
| Cuenta · Planificación | `resultados` | ¿Funcionó lo que aplicamos? | Lo aplicado y su resultado · Experimentos |
| Cuenta · Planificación | `ajustes` | ¿Qué sabe la herramienta de esta cuenta y se descargó todo? | Ajustes de planificación · Datos de planificación |

- **Días que aún no cuentan (24 dic 2026, AI-12):** hoy y los 2 últimos días van juntos en «Aún no cuentan» del Resumen. En el resto de
  pantallas las cifras acaban en el último día que cuenta. Hoy es la suma de las horas ya guardadas, la misma de Datos · `horas`.
- **Cabecera persistente de la cuenta** (`cuentas/[accountId]/layout.tsx` → `account-header.tsx`): nombre, número copiable,
  nivel, «Simulada», «Abrir Google Ads» (nunca en simuladas), cliente, leads, frescura de métricas, próxima revisión (vencida
  → vista `revision`) y «Sin comprobar», en las ocho sub-pestañas. Las sub-pantallas no llevan cabecera propia ni «Volver».
  Última miga: «{cuenta} · {pestaña}».
- **Anclas del índice antiguo del Resumen** (`LEGACY_ANCHORS`): `hallazgos`, `campanas`, `acuerdo`, `reglas` → `estado`;
  `guion`, `dinero`, `margen`, `visibilidad`, `despues-del-clic`, `cierre`, `cambios` → `revision`. Una que llega a la otra
  vista cambia de vista y abre el plegado que la contiene.
- **Entrar a revisar:** desde Cartera, la celda «Próxima revisión» vencida lleva a `revision`; el nombre de la cuenta, a `estado`.
- **Datos:** sus 4 vistas (`dias`, `campanas`, `conversiones`, `horas`) ya existían; el periodo es una barra, no una sección.
- **Tanda 2 (3 dic 2026): Términos, Mes e informe y Planificación** (`TERMINOS_VISTAS`, `MES_VISTAS`, `PLAN_VISTAS`;
  `terminosHref`, `mesHref`, `planHref`). No se quitó ninguna pieza ni acción; **sin validar en navegador**.
  - **Términos:** encima de las pestañas, una línea de estado («Lote del 28 nov · 143 términos · 312 € · próximo el 5 dic»);
    un error de la descarga se ve en esa línea y como aviso en la pestaña «Listas y estado». Los enlaces de Hoy, de los
    hallazgos y del chat no llevan `vista=` y caen en `lote`. La tabla de términos en crudo no se duplica: es el nivel
    «Términos de búsqueda» de Rendimiento, enlazado desde `explorar`. «Rehacer el lote» vive en `listas` (las otras vistas
    lo enlazan).
  - **Mes e informe:** `?mes=` viaja con la vista y la vista con el selector de mes. La pestaña «Cierre» avisa si el mes
    terminó y no está cerrado; «Informe al cliente» dice «borrador», «pendiente de aprobación» o «mes en curso».
  - **Planificación:** «Revisión de planificación» deja de ser sección y es la barra común a las cinco vistas (de cuándo
    es, leída o no, el recuento y sus botones); «Copiar revisión trimestral» solo sale en `cliente`. Cada pestaña lleva el
    recuento de cosas que mirar de sus secciones. «Ver la planificación completa» (Revisión, punto 5) cae en `margen`.
  - **Cambios sin guardar:** las pestañas de vista navegan sin recargar, así que el aviso del navegador no salta. Si un
    formulario tiene cambios (marcador `data-sin-guardar`: el informe y el cierre de mes), el primer clic en otra vista no
    navega y avisa; el segundo sale. Los botones de mes todavía no tienen esta guarda.
- **ADS-17 (17 dic 2026, cambios locales en `codex/ads-departamento-17`; sin revisión de Codex ni publicación).** Ninguna
  ruta nueva (§2 igual); solo Leads → cliente gana vistas, declaradas en su `page.tsx`. `_piloto/` es carpeta privada de
  Next.js, no una ruta. Decisión AI-11.
  - **Hoy · `hacer`:** lo del piloto de Ads va **dentro** de «Tareas por aprobar» («Por aprobar» y «Por verificar», 3 filas
    a la vista, resto plegado y paginado con `pa` y `pv`). Los lotes con negativas aprobadas sin aplicar van dentro de
    «Lotes». «Asignar piloto» solo para administración y enlaza a `/dashboard/cabina/ajustes`.
  - **Datos · `horas`:** debajo del día suelto, la matriz día de la semana × hora del periodo, con CSV. Solo describe.
  - **Planificación (las cinco vistas):** secciones en lista compacta; respuestas en tres grupos. Las franjas horarias de
    PUJ-07 salen en la sección «Planificación» de la vista `margen` (`section: 'planificacion'`), como «Revisar» sin
    botón de ajuste.
  - **Términos · `lote`:** franja de siguiente paso encima, tabla paginada con filtros y ancla `#aplicar`.
  - **Acuerdo y Mes · `cierre`:** lectura arriba y lo demás plegado con resumen.
  - **Avisos de términos** (Telegram y correo): llevan a Términos · `lote` de su cuenta, no a Hoy.
  - **Manual frente a diagnóstico:** toda acción nueva se aplica a mano en Google Ads o es una decisión dentro de la
    herramienta. Matriz y franjas son diagnóstico; aprobar en el piloto no escribe. Estados por técnica en
    `docs/ads/OPTIMIZACION-PPC.md`.
  - **Integraciones, medición y laboratorio (ADS-17-MAPA, mismo criterio AI-11: dentro de bloques existentes, plegados).**
    Todo en curso, sin revisión de Codex ni uso real:
    - **Datos · `campanas`:** tabla por dispositivo con CSV. **Datos · `horas`:** llamadas y formularios por franja desde
      un CSV abierto en el navegador.
    - **Resumen → auditoría:** «Recorrido de la medición». **Resumen → Visibilidad:** «Competidores en la subasta» (CSV en
      el navegador).
    - **Planificación:** botón «Manual de técnicas» en la barra común (la guía; sus enlaces solo usan rutas de §2 y vistas
      de `lib/ads/vistas.ts`). Plegado «Ensayar un cambio» en `margen` y `dinero`, solo con «edit». LAN-07 (embudo con
      GA4) entra como un elemento más de la revisión.
    - **Leads → cliente (ADS-17-UXNAV):** tres vistas exclusivas `?vista=` en lugar de anclas: `seguimiento` (por
      defecto; leads, calidad y cohortes), `embudo` (etapas y oportunidades) y `formularios` (reparto de GoHighLevel).
    - **Planificación · `resultados`:** plegados del laboratorio al final de cada bloque (`lab-services.tsx` y
      `lab-experiments.tsx`), cerrados hasta abrirlos.
    - **Sin pantalla:** `/api/ads/ghl/events` es una ruta de API (no `page.tsx`, no entra en §2), apagada por defecto.

## 3. Árbol y profundidad

```
Google Ads                                             (columna global; la cuenta, en pestañas)
├─ Toda la agencia
│  ├─ Mi día                 tareas en orden; hoy en la cartera, en una línea
│  │  └─ Tarea               (/hallazgos/[id])
│  ├─ Todas las cuentas      estado, periodo y «Descargando» en las recién añadidas
│  ├─ Cambios · Búsquedas · Medición
│  ├─ Practicar · Equipo y avisos
│  └─ Añadir una cuenta · Ajustes (admin)
└─ Una cuenta
   ├─ Resumen                «Aún no cuentan» y, si es nueva, su puesta al día
   ├─ Qué hacer · Por qué · Campañas · Búsquedas
   ├─ Mes · Informe · Revisión · Objetivo
   └─ Todos los datos        las pantallas anteriores (Datos, Rendimiento, Términos, Planificación…)
```

Capas de navegación apiladas (HECHO, R4 §1.2): en Datos, cinco (menú, migas, pestañas del módulo, sub-pestañas de la
cuenta y vistas de Datos) más los botones de periodo; en Resumen, cuatro más un índice fijo de anclas.

## 4. Entidades y dónde viven

| Entidad | Datos | Pantalla | Nota |
|---|---|---|---|
| Cliente | `clients` (núcleo), `ads_clients`, `ads_lead_clients` | Leads va por cliente; Cartera enseña cliente y nivel | El acuerdo es del cliente, no de la cuenta |
| Cuenta | `ads_accounts` | Cartera y ficha con ocho sub-pestañas | Unidad de navegación |
| Campaña | `ads_campaigns`, `ads_daily_campaign`, `ads_hourly_campaign`… | Dos tablas: Resumen → «Campañas» y Datos → «Por campaña» (P6) | Sin pantalla propia |
| Término de búsqueda | `ads_terms`, `ads_term_*` | Sub-pestaña Términos | — |
| Landing | `ads_landing_urls` (`lib/ads/landing.ts`) | Resumen → «Después del clic» y como hallazgos | Sin superficie propia (P8) |
| Anuncio, palabra clave, grupo | Sin tabla propia (fotos y políticas) | Planificación y auditoría | Sin vista |
| Hallazgo | `ads_findings`, `ads_finding_responses` | Hoy, ficha, pantalla propia | 15 tipos (`lib/ads/finding-rules.ts`) |
| Lead | `ads_lead_links`, `ads_lead_lists`, `ads_lead_uploads` | Leads | Por cliente |
| Etapa y oportunidad del CRM (ADS-17, en curso) | `ads_ghl_stage_configs`, `ads_ghl_stage_secrets`, `ads_ghl_stage_events` (0115); el reparto de formularios en `client_connections.detail` | Leads → cliente · `embudo` (cohortes en `seguimiento`) | Por cliente y embudo; sin datos personales ni ids en claro |
| Prueba del laboratorio (ADS-17, en curso) | `ads_plan_data` con tipos `lab_*` | Planificación · `resultados` (plegados) | Por cuenta, separado por cliente |

**Consecuencia:** una función nueva sobre landings, anuncios o palabras clave no tiene hoy dónde colgar. Es la primera
decisión de arquitectura de información que pedirá una petición así (P8): se resuelve con `/arquitecto-producto planificar`.

## 5. Registro de decisiones

AI-01 a AI-05 se reconstruyeron el 1 dic 2026 a partir del código, sus comentarios y `docs/ESTADO.md`: la decisión es lo
que hace el código; **la fecha y quién la aprobó son aproximadas y no se han verificado una a una**. AI-06 y AI-07 son
decisiones de Enric del 1 dic 2026.

| ID | Fecha | Decisión | Motivo | Aprobó | Estado |
|---|---|---|---|---|---|
| AI-01 | 2026-11-29 | Navegación propia en dos niveles: pestañas del módulo y sub-pestañas de la cuenta, como enlaces con `aria-current` | Antes solo había una entrada en el menú y Aprendizaje solo se alcanzaba desde Planificación (revisión de Fable, U16) | Enric (tanda 4) | vigente |
| AI-02 | 2026-11-29 | Leads se organiza por cliente, no por cuenta | El CRM es del cliente; una cuenta puede no tener leads propios | Diseño del paquete D | vigente |
| AI-03 | 2026-11-28 | La cuenta es la unidad de navegación; no se replica la jerarquía de Google Ads (campaña, grupo, anuncio) | La herramienta vigila y propone; el detalle se mira en Google Ads (`docs/ESTADO.md` §6.7x) | Enric (diseño técnico) | vigente |
| AI-04 | 2026-11-29 | `/dashboard/ads/cuentas` sin cuenta redirige a Cartera | Las migas enlazan ese tramo; la lista de cuentas es la Cartera | Tanda 4 | vigente |
| AI-05 | 2026-11-29 | Una cuenta y sus pantallas marcan «Cartera»; un hallazgo y el diagnóstico marcan «Hoy» | Cuelgan de donde se llega a ellos a diario | Tanda 4 (U16) | vigente |
| AI-06 | 2026-12-01 | Piloto del Product Architect: la ficha de la cuenta (contexto persistente) y la estructura de la información en la entrada al módulo (Hoy): demasiadas secciones apiladas en vertical | Problemas demostrados (P1, P11, P14, P15, P19) y observación de Enric sobre el desplazamiento | Enric (decisión 7, ampliada) | tanda 1 construida en la rama (AI-08), sin validar en navegador |
| AI-07 | 2026-12-01 | Añadir siete nombres de miga en `components/app-shell/nav.ts` (`datos`, `hallazgos`, `avisos`, `conexion`, `dia-cero`, `previa`, `guia`) | Las migas dicen «Detalle › datos»; no hay alternativa completa dentro de Ads (P2) | Enric (decisión 8) | aplicada en el piloto (rama, sin fusionar) |
| AI-08 | 2026-12-01 | Vistas con `?vista=` (Hoy: `hacer`, `espera`, `actividad`, `tecnico`; Resumen: `estado`, `revision`), cabecera persistente de la cuenta en el layout, «Por decidir» en filas compactas (variante B) y regla PA-PRES-01 | Hoy tenía hasta 11 bloques y el Resumen 12 más un índice de 11 anclas; diseño v2 de Fable tras la auditoría de Opus; construido por Opus y supervisado por Fable | **pendiente de Enric y de Eury** (A/B, Estado/Revisión, Visibilidad, PA-PRES-01) | propuesta, construida en la rama, sin validar en navegador |
| AI-09 | 2026-12-11 | Alta en bloque de las cuentas como hija de Ajustes (`/ajustes/cuentas`, miga «Cuentas» ya existente, sin tocar `nav.ts`), no como sexta vista de Ajustes ni ampliando la tabla de cuentas de «Conexión y cuentas». Gestor, código postal y CPL son del cliente: se editan en la primera fila de cada cliente. «Seguir» va por fila, nunca marcado por defecto y con tope de 5 cuentas nuevas por envío. Los correos de la agencia son globales: línea de estado con enlace a «Descarga y cupo», sin segundo editor | Lo que frena a la gestora es completar la ficha cuenta por cuenta en tres pantallas (Ajustes, ficha del cliente, Acuerdo). Revisión de Fable (arquitecto-producto) y auditoría de Fable sobre los datos; agrava P5 (otra subpágina de Ajustes por botón) | Enric aprobó la función; ubicación por el protocolo, pendiente de su revisión | construida en la rama, sin validar en navegador |
| AI-10 | 2026-12-12 | Recorte de texto (tanda 1): «Urgente» y «Vencido» de Hoy también nacen en filas, con la primera abierta (`URGENTE_COMPACTO` en `hoy-views.tsx`; antes, G1 del piloto las dejaba enteras). La receta genérica de cada hallazgo («por qué importa» y «qué hacer») va plegada en «Cómo se resuelve», abierta solo en la pantalla del hallazgo. La frescura del detalle del Resumen, una vez arriba del panel | Eury y Enric vieron Ads «agobiante»: seis urgencias enteras repetían seis veces la misma receta (medido el 12 dic, docs/diseno/PLAN-RECORTE-ADS-2026-12-12.md) | Claude (skills contenido-interfaz y diseno-visual), pendiente de revisión de Enric y Eury | construida; si no gusta, se vuelve con la constante |
| AI-11 | 2026-12-17 | ADS-17: lo nuevo entra en bloques que ya existen, sin rutas, pestañas ni vistas nuevas. El piloto va dentro de «Tareas por aprobar» de Hoy, la matriz por horas dentro de Datos · `horas`, las franjas dentro de PUJ-07 y los avisos de términos llevan a Términos · `lote`. Tablas largas con altura acotada y cabecera fija; lo cerrado, plegado con recuento | Eury trabaja desde Hoy y la cuenta; un bloque o ruta más agrava P3 y el presupuesto PA-PRES-01. El método de referencia es `docs/ads/OPTIMIZACION-PPC.md` (análisis propio con Optmyzr como referencia de oficio, sin copiar su producto) | Encargo ADS-17 de Codex; pendiente de su revisión y de Enric | cambios locales en la rama, sin validar ni publicar |
| AI-12 | 2026-12-24 | Los días que aún no cuentan se enseñan aparte y con una sola palabra: hoy con su hora, «sin cerrar» si el día está abierto. Van en la rejilla del Resumen (sale la tarjeta «Revisión completa de Brain», que pasa a una línea de «Revisión quincenal») y en la cabecera de Mi día, sin bloque nuevo. Una cuenta recién añadida enseña su descarga en el sitio del veredicto. «Hace un año también bajó» solo anota: no rebaja ni esconde avisos | Eury veía «sin datos» o cifras sin explicar por la mañana, y una bajada de toda la cartera sin saber si era la época. Descartado sumar hoy a las cifras del periodo: se leería como una caída | Plan `PLAN-DATOS-FRESCOS-2026-12-24.md` (versión 2), diseño de Fable | construida en la rama `feature/ads-frescos-c`, sin validar en navegador |
| AI-13 | 2026-12-24 | Google Ads es una entrada propia de la columna global, con sus nueve secciones debajo; los once apartados de la cuenta van en pestañas bajo una barra con su nombre. Se retiran la tira de 60 px, el menú de 240 px y el tema oscuro forzado. La ve también el lector. Sustituye a AI-01 en lo que toca a las pestañas de módulo | Regla «una sola columna y un solo tema»: parecía otra herramienta. Como tercer nivel bajo Clientes no cabía en un portátil; una columna que cambia de contenido esconde el resto de Brain | Enric (24 dic) | vigente |

### Decisiones abiertas (no tomadas)

| Tema | Por qué no se toma aún |
|---|---|
| Juntar «Avisos» en un solo espacio de Ajustes (P3, P5) | Toca el camino de encender avisos antes de la primera cuenta real; esperar a las dos semanas en sombra (informe §23.3) |
| Separar «Resumen» de «Revisión» en la cuenta (P19) | Construido como mínimo reversible (AI-08: volver es pintar las dos vistas seguidas); decide la gestora al verlo. Si pide partir Revisión: «Repaso (1-5)» y «Cierre (6-7)» |
| Una sola tabla de campañas (P6) | Segundo corte del piloto |
| Lista e histórico de hallazgos; nombre y sitio del diagnóstico (P4) | Segundo piloto candidato («el hallazgo de punta a punta») |
| Sitio para landings, anuncios y palabras clave (P8) | Se decide con la primera petición que lo necesite |
| Presupuesto de pantalla (máximo de bloques de primer nivel por vista) | Propuesto como PA-PRES-01 (`PATRONES-UI-ADS.md` §5); hasta que Enric lo apruebe, la prueba informa y no bloquea |

## 6. Problemas abiertos de arquitectura de información

Detalle y evidencia en `AUDITORIA-UX-2026-12-01.md` §3. Resumen: P1 la cuenta sin cabecera persistente; P2 migas rotas;
P3 avisos en siete sitios; P4 `/hallazgos` no es la lista de hallazgos; P5 subpáginas de Ajustes como botones; P6 dos
tablas de campañas; P7 Leads por cliente sin vuelta a la cuenta; P8 entidades sin sitio; P9 el hallazgo enlaza a sí
mismo y siempre vuelve a Hoy; P11 tres maneras de volver; P19 once secciones seguidas en el Resumen.
