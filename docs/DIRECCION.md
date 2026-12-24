# Dirección de Brain

Vigente desde el 15 de diciembre de 2026. Enric define objetivos y límites. Antes de cambiar el reparto, la autoridad o el alcance, registra aquí la decisión que sustituye a la anterior, su fecha y el motivo. Los archivos de sesión conservan el histórico. Una instrucción de diseño no concede permisos sobre un cliente ni prueba el estado del servidor.

## Resultado de negocio

Queremos que Enric dedique una o dos horas al día a gestionar la operativa y que el equipo pueda seguir cuando él se desconecte. Las cinco horas semanales del modelo de pilotos son una meta específica de supervisión, no una medición de toda la jornada. Mediremos decisiones pendientes, interrupciones, minutos de gestión, trabajo reabierto e incidencias de clientes. Distinguir espera de tiempo activo. Una tarea sin observaciones no acredita inactividad.

## Decisiones vigentes

| Quién | Responsabilidad | Límite o dependencia |
|---|---|---|
| Mayelin | Vídeo y marca Enric Tabilo, guiones, artículos, aprendizaje y experimentación semanal con IA | Si falta material puede preparar guiones y archivo. Enric revisa y autoriza la publicación de reels. Desde la reunión del 14 de diciembre ya no actualiza plugins. |
| Jesús | Web, landings y sus textos, Club Pilates, formularios y acciones técnicas de SEO aprobadas | Enric conserva la estrategia. El aviso de que le notifiquen una actualización no demuestra que la ejecute. |
| Eury Genaro | Google Ads y comprobación de promociones en anuncios | Respetar la espera hasta la siguiente revisión si hacen falta datos. La I+D se limita a apoyo acordado compatible con Ads. No ampliar permisos por el puesto. |
| Enric | Prioridades y estrategia, decisiones sensibles, autorizaciones y feedback sobre entregas | Si una pieza espera su decisión, el bloqueo es de dirección. |
| Ejecución de plugins | Titular y suplencia por confirmar antes de la siguiente ronda | Comprobar el reparto efectivo por cliente. Una asignación de mantenimiento de un cliente no asigna toda la cartera. Avisar a Enric una vez si no está resuelto. |

Estos acuerdos sustituyen el reparto anterior de [Modelo operativo](MODELO-OPERATIVO-IA.md) y [guion del equipo](GUION-EQUIPO-PILOTOS.md). Reutilizar la [cabina](../lib/operaciones/cabina.ts) para titulares y suplentes. Los permisos de servidor siguen siendo vinculantes. Las fichas operativas solo recogen información profesional autorizada.

## Orden de trabajo

| ID | Resultado que se comprobará | Alcance |
|---|---|---|
| F0 | Cualquier sesión con acceso recupera las decisiones, detecta cambios ya fusionados y puede devolver una entrega a Claude | Solo coordinación, documentación, pruebas y control previo. Sin publicar. |
| OPT | Optimizar el consumo antes de continuar F1. Separar perfiles de modelos y medir el coste por tarea resuelta. | [Puntos 2, 3 y 4](sessions/2026-12-16-12-retomar-optimizacion-brain.md). Trabajo local sin publicación ni aumento de presupuesto. |
| F1 | A las 07:00 de Madrid, el último cierre esperado de cada persona y lo que necesita decisión aparecen una sola vez | Solo tras encargo. Web privada primero, correo opcional. Separar ausencia de fallo de lectura. |
| F2 | «¿Qué hago ahora?» ofrece una tarea propia autorizada, motivo, enlace y alternativa | Reutilizar agente y fichas. Comprobar identidad por ID, aislamiento, casos y permisos antes de ampliar contexto. |
| F3 | Una promoción de un solo club pasa de landing verificada a revisión de anuncios exactamente una vez | Ensayar oferta, vigencia, formulario, avisos y duplicados con datos ficticios. Sin campañas ni publicaciones reales. |

Los desarrollos ya existentes de SEO, Ads y Director de cuenta siguen su curso acordado. Esta lista ordena la iniciativa de autonomía del equipo. No abre fases nuevas, no activa temporizadores y no permite rehacer módulos ya verificados.

## Quién decide sobre el software

**PROTOCOLO-REVISION, decisión de Enric del 22 de diciembre de 2026.** Se trabaja solo con Claude: construye Opus y revisan otros modelos, según la tabla «Quién construye y quién revisa» de [CLAUDE.md](../CLAUDE.md). Sustituye a MODELOS-002 y MODELOS-003 y al papel de Codex como validador, aquí y en Seguimiento. Todo cambio de diseño, en cualquier área, pasa por `auditor-ux`. Motivo: que quien construye no se audite a sí mismo y que la revisión no se pueda olvidar. Los párrafos siguientes sobre Codex se conservan como histórico. Detalle en la [sesión](sessions/2026-12-22-23-protocolo-revision.md).

Claude mantiene sus controles de arquitectura, agentes revisores, pruebas, UX y reversión sobre una versión identificable.

**CLAUDE-TRES · 22 de diciembre de 2026.** Enric pide resolver el bloqueo del coordinador y trabajar con tres Claude más Codex en paralelo. Se autoriza un máximo de tres reservas globales disjuntas, manteniendo exclusión para llamadas sin ámbito. Codex puede implementar la corrección del coordinador y trabajo independiente, además de integrar y validar Ads. Esta decisión sustituye el máximo de dos de CLAUDE-PARALELO. Para autenticar el canal se añade únicamente `platform.claude.com:443`, destino oficial de renovación OAuth, junto a `api.anthropic.com:443`; continúan proxy, rechazo de otros destinos, herramientas vacías, restricciones MCP y relevo por cuota. Sin ampliar acceso a clientes ni autorización de publicación. Evidencia en [la sesión](sessions/2026-12-22-claude-tres.md).

**CLAUDE-PARALELO · 21 de diciembre de 2026.** Enric autoriza dos encargos simultáneos de Claude Opus 5.6 por el canal oficial, con sesiones independientes y archivos asignados sin solapamiento. Esta decisión sustituye únicamente la prohibición de paralelismo de MODELOS-002 y la selección anterior de Opus 5.5 para Ads v2. Máximo dos reservas globales; las llamadas sin ámbito declarado siguen siendo exclusivas. Codex integra y valida las propuestas, sin ampliar herramientas, permisos, presupuesto contratado ni autoridad sobre datos reales. Detalle y evidencia en [la sesión](sessions/2026-12-21-claude-paralelo.md).

[MODELOS-003](sessions/2026-12-17-reparto.md) amplía el selector con 50-50. Organiza el trabajo en pares de fases de esfuerzo comparable. Codex asume la primera y Opus apoya la segunda. Se conserva el responsable al corregir salvo cambio de modo. La cuota y los permisos tienen prioridad.

[MODELOS-002](sessions/2026-12-17-selector.md) sustituye a MODELOS-001. El selector local conserva el reparto hasta que Enric lo cambie o se detecte un límite de Claude. Codex asume todo por defecto. Con Claude activo, una sesión de Opus por objetivo, sin paralelismo, con registro de consumo disponible y revisión de Codex. Las órdenes sobre cuota prevalecen sobre los repartos históricos.

Objetivos completos ([AUTONOMIA-001](sessions/2026-12-16-autonomia-001.md)), decisión de Enric del 16 de diciembre de 2026. Sustituye las paradas entre fases para pedir permiso. Enric encarga un objetivo una vez. Codex fija criterios y fases, ejecuta según el selector local, valida y corrige con el mismo ID y continúa sin detenerse por hitos. Solo informa al final o si hay un bloqueo real. El estado local de [objetivos](../scripts/brain_objetivo.py) da continuidad, pero no concede permisos ni sustituye la autorización de riesgo alto ni el control previo a publicar. Se respetan las consultas sin ejecución, la pausa y la cancelación. Motivo: reducir las interrupciones de dirección.

| Riesgo | Criterio y revisión |
|---|---|
| Bajo | Ayuda o documentación informativa sin cambios operativos. Controles normales de Claude. Evitar despliegues innecesarios. |
| Medio | Funcionalidad interna reversible o automatización sin efectos externos. Revisión de `revisor-codigo` y, si cambia interfaz, de `auditor-ux`, antes de producción. |
| Alto | Datos reales, dinero, autenticación, permisos, acciones externas, migraciones, instrucciones de autoridad y publicación. Las mismas revisiones y, además, Enric autoriza expresamente la versión y sus efectos. |

Propón el riesgo antes de delegar. En caso de duda, usa el superior. El comprobador solo aplica mínimos por rutas. El código de interfaz cuenta al menos como medio aunque sea pequeño. Si el efecto lo exige, registrar un riesgo mayor. Una etiqueta no permite reducir el mínimo ni levantar una prohibición anterior.

Antes de publicar, [el procedimiento técnico](DESPLIEGUE.md) contrasta la versión del servidor con el candidato final, incluida la fusión. Si la versión cambia, revalidar el nuevo rango. La aprobación de una entrega no concede permiso permanente para publicar webs, modificar campañas, enviar correos u operar con datos reales.

## Qué conservar

### Google Ads v2 · 21 de diciembre de 2026

Enric aprueba continuar desde la fase 0: Codex planifica y revisa; Claude Opus 5.5 implementa. Se conserva el circuito de escritura en Google Ads con confirmación humana, reservado al responsable (`admin` o superior), sin retirar las demás barreras ni ampliar permisos que hoy requieren `super_admin`. Se pueden adelantar las dependencias del plan para construir en orden correcto. Las causas no demostradas siguen siendo hipótesis; no se convierten en hechos por copiar un diseño. Ninguna función se elimina. El visto bueno es de desarrollo, no de publicación ni de ejecución en cuentas reales. Las restantes decisiones de la sección 11 siguen pendientes. Evidencia y límites en [la sesión v2](sessions/2026-12-21-ads-v2.md).

Enric confirma seguir fielmente el rediseño entregado, conservando «Cambios por revisar» como sección y «Solo lo mío» como filtro en Mi día (sección 11, puntos 7 y 8 resueltos). Continuar el plan y preguntar únicamente ante una contradicción real que requiera su decisión; no reabrir elecciones ya expresadas ni sustituir la UX por preferencias técnicas. Los requisitos incompletos no se rellenan con cifras de muestra.

**Cambio del 24 de diciembre de 2026 (Enric).** Una sola columna izquierda y un solo tema en toda la plataforma. En esto la regla manda sobre el rediseño v2: Google Ads es una entrada propia de la columna global, visible también para el lector, con sus secciones debajo; los apartados de una cuenta van en pestañas. La columna se puede abrir siempre, a cualquier ancho. El informe al cliente se ve como el resto de tarjetas. Detalle en [CLAUDE.md](../CLAUDE.md).

Mantener decisiones profesionales verificables, enlaces a pruebas autorizadas y resultados observados. No incluir salarios, problemas personales, secretos, mensajes privados ni datos individuales de clientes en el índice, registros o pruebas. Revisar la prioridad si una funcionalidad ya disponible no se usa o aumenta la carga de dirección.

### Excepción temporal ADS-65 · 18 de diciembre de 2026

Enric delegó en Codex los pasos del ensayo de desarrollo en Chrome tras aprobar los cuatro recursos y su retirada. Solo en el panel local de la copia Brain-LAB pausada, sin anuncios. Se mantienen los billetes por operación, límites, recibos, relectura y registro del operador delegado. Las campañas originales solo aportan histórico. No autoriza activar, publicar ni extender la delegación a la operativa ordinaria. Termina con el ensayo.

Actualización del mismo día para ADS-65. Enric amplió las pruebas a entrenadorpersonaloriol, incluida una activación temporal solo si la prueba la necesita. En CentrosDym permite validar datos de la activa y ensayar en pausadas manteniéndolas pausadas. Se prioriza la copia Brain-LAB. Se mantienen los controles de usuario, alcance y confirmación de Brain. No hay autorización nueva para publicar esta entrega. Primero completar el circuito técnico. Al final revisar el departamento completo desde la perspectiva del piloto.
