# Seguimiento de entregas

Punto de partida del 15 de diciembre de 2026. Para cada encargo, una fila abierta y una sesión de evidencias. Al cerrar, mueve el detalle a la sesión y conserva aquí solo compromisos activos y el enlace. El historial de Git y el registro local permiten volver al cambio exacto. No confundir la fecha del documento con la fecha de implantación.

| ID | Estado inicial y responsable | Próxima comprobación |
|---|---|---|
| [BRAIN-HABILIDADES](web/habilidades/ESTADO.md) | Claude. Plan aprobado por Enric el 31 dic: cada trabajo de Brain, una habilidad en su carpeta. Base en `feature/habilidades-base` ([sesión](sessions/2026-12-31-23-brain-por-habilidades-base.md)), migración aditiva 0128. Tanda 2, habilidades nuevas y diagnóstico semanal ([sesión](sessions/2026-12-31-20-brain-habilidades-tanda-2.md)). Tanda 3, ensayos, plugin 2.1, traducir, reseñas e informes ([sesión](sessions/2026-12-31-21-brain-habilidades-tanda-3.md)). Tanda 4, pruebas reales y plugin 2.1.1 ([sesión](sessions/2026-12-31-22-brain-habilidades-tanda-4.md)). | Repetir en real sección (Elementor), traducir y canonical con el plugin 2.1.1. |
| [BRAIN-EJECUTA](sessions/2026-12-31-12-brain-ejecuta-y-comprueba.md) | Claude. Brain hace tareas de SEO en webs, las comprueba y quedan para revisar. Desplegado el 31 dic (`0c342e6b`), migración aditiva 0127. [Plugin 2.0.1](sessions/2026-12-31-16-plugin-2-0-1.md) publicado (`03126151`). [Estreno en muynoni.com y decoranwo.com](sessions/2026-12-31-18-estreno-en-webs-reales.md): descripciones, enlaces y textos bien; arreglos y plugin 2.0.2 publicados (`6303081e`) y repetidos bien en las dos webs. [Más trabajos](sessions/2026-12-31-19-brain-mas-trabajos.md) en `feature/brain-mas-trabajos`. | Publicar la rama y probar las direcciones rotas en DecoranWo. Después, Jesús. |
| [TAREAS-BRAIN](tareas/ESPECIFICACION-TAREAS.md) | Claude. T1 a T4 construidas en `feature/tareas-brain` ([sesión](sessions/2026-12-30-00-tareas-brain.md)), con migración aditiva 0126. | Revisiones, confirmación de Enric y despliegue. Después: que Jesús lo use, y medir a las dos semanas. T5 lo decide Enric. |
| [ESTRATEGIA-OBJETIVO](sessions/2026-12-28-15-estrategia-objetivo-y-avisos.md) | Claude. En producción desde el 28 dic (`25a96601`, sin migración). | Notas menores de las revisiones, en el documento de sesión. |
| [ESTRATEGIA-ADELANTAR](sessions/2026-12-28-18-adelantar-y-comprobar.md) | Claude. Desplegado el 29 dic (`7d7229ee`), sin migración. | Las cinco tareas repetidas de RFserveis siguen abiertas en Brain (ver Pendientes de la sesión). |
| [ESTRATEGIA-SEO](sessions/2026-12-26-17-estrategia-seo.md) | Claude. En producción desde el 26 dic (`a7753611`, migración aditiva 0125). | Enric corrige el objetivo de Rfserveis y decide la propuesta. Primeros encargos reales en ClickUp sin comprobar. |
| [SEO-V2](sessions/2026-12-26-10-seo-v2.md) | Claude. Construido en `feature/seo-v2` con la migración aditiva 0124. Mirado en una copia aislada con clientes inventados. En producción desde el 26 dic (`c8ad8a86`). | Enric y Jesús lo prueban. Clave de imágenes y saldo de DataForSEO (Enric). Primer borrador real: CentrosDym. |
| [COLUMNA-UNICA](sessions/2026-12-24-18-columna-unica.md) | Claude. Publicado el 24 dic (`8a65cbe1`) con autorización de Enric y sus siete excepciones aceptadas. [Retoques](sessions/2026-12-24-20-columna-pendientes-menores.md) publicados el mismo día (`f79343dc`) y mirados en producción. | Ninguna. |
| [ADS-ANCHOS](sessions/2026-12-25-12-ads-anchos-y-pendientes.md) | Claude. Un solo ancho en Ads y pendientes menores del 23 y 24 dic, publicados el 25 dic (`7144995e`) y mirados en producción. [Previsión con 7 días](sessions/2026-12-25-21-ads-prevision-minima.md) publicada el 25 dic (`46ffd118`). [Misma previsión en Mes](sessions/2026-12-25-23-ads-mes-misma-prevision.md) publicada el 26 dic (`60744d06`). [Previsión de madrugada](sessions/2026-12-26-01-ads-prevision-de-madrugada.md) publicada el 26 dic (`4cd9f096`). [Texto «previsto»](sessions/2026-12-26-02-ads-texto-previsto.md) en `fix/ads-texto-previsto`, riesgo alto. | Publicar el texto; validación de Eury. |
| [ADS-V2](sessions/2026-12-23-ads-v2-pantallas.md) | Claude. Las 19 pantallas, publicadas el 23 dic (`23fd7882`) con la migración 0123 y miradas con las 29 cuentas reales. Incluye [permisos](sessions/2026-12-21-ads-v2.md), [tipo de cuenta y direcciones](sessions/2026-12-21-ads-v2-d1.md), [fechas maduras](sessions/2026-12-22-ads-v2-mes.md) y [navegación](sessions/2026-12-22-ads-v2-navegacion.md); su [lateral](sessions/2026-12-22-ads-v2-lateral.md) lo sustituyó COLUMNA-UNICA. | Validación de Eury. |
| [PROTOCOLO-REVISION](sessions/2026-12-22-23-protocolo-revision.md) | Claude. En `main` y en uso: el despliegue exige las dos revisiones. | Ninguna. |
| [CLAUDE-PARALELO](sessions/2026-12-21-claude-paralelo.md) | Completado en local: dos Opus 5.6 reales simultáneos, archivos disjuntos y sesiones separadas. 120 pruebas administrativas y revisión aprobadas. | Mantener ID y subtarea en correcciones; sin publicación. |
| [CLAUDE-TRES](sessions/2026-12-22-claude-tres.md) | Coordinador corregido en 2314fa16 y tres Opus 5.6 simultáneos acreditados. Pruebas administrativas y revisión aprobadas. | Cierre registrado sobre 040bb2b0; sin publicación. |
| [ADS-OPT-CENTRO](sessions/2026-12-20-ads-opt-centro.md) | Centro de optimización. | Validar tras despliegue con cinco perfiles simulados. |
| [ADS-DETECTA](sessions/2026-12-19-ads-detecta.md) y [ADS-BANDEJA](sessions/2026-12-19-ads-bandeja.md) | Publicados en e5bf5ae6. Junior QA vio 18 entradas, incluidas las externas. | Comprobar separación en el centro nuevo. |
| [ADS-OPORTUNIDADES](sessions/2026-12-19-ads-oportunidades.md) | Preparación desde Resumen y filtro en Rendimiento. | Contrastar producción con Enric y Junior QA tras publicar. |
| [ADS-ENTRADA](sessions/2026-12-19-ads-entrada.md) | Codex, validado en local sobre 740b4827. | Pendiente de publicación y comprobación con Google. |
| [ADS-65](sessions/2026-12-19-ads-panel-y-portada.md) | Publicado en 740b4827. Portada pública, recomendaciones contextuales, 59 operaciones de panel y seis con flujos específicos. | Pendiente aceptación de Google en cuentas reales. [Histórico](sessions/2026-12-18-ads-cierre.md). |
| [MODELOS-003](sessions/2026-12-17-reparto.md) | Selector 50-50 por fases integrado en main local en 7416866d. | Integrar el registro en las demás copias al actualizar la rama. |
| F0 | [Integración local y dos consolas](sessions/2026-12-16-11-f0-consolas.md). Probados el intercambio directo y la corrección supervisada. | Sin publicar. Consultar la validación del SHA de `main` en el registro local. F0-001 sobre `240b7aa` conserva su estado histórico. |
| OPS-01 | Enric, por decidir. **Decisión de negocio**, fuera del cierre técnico. | Confirmar quién ejecuta las actualizaciones de plugins y qué clientes cubre antes de la siguiente ronda. No duplicar avisos. |
| OPT | Integrado en main local en `c662e53` ([evidencia de OPT-2 a OPT-4](sessions/2026-12-16-12-retomar-optimizacion-brain.md#cierre-local)). Tarea local «Brain - Fuentes IA»: última ejecución el 16/12 a las 13:33:40 con código 0 y próxima el 17/12 a las 08:00. | Uso real, excluido del cierre: créditos de suscripción, coste por tarea fuera de la muestra y selección efectiva del chat de escritorio. |
| F1 | [Parte privado de cierres](sessions/2026-12-16-f1-parte-privado.md), integrado en `5ba2933`. | La activación real y la publicación requieren su propia autorización. |
| F2 | [«¿Qué hago ahora?» sin IA](sessions/2026-12-16-f2-siguiente-tarea.md), integrado en `8626bff`. [CIERRE-001](sessions/2026-12-16-cierre-brain.md) marca `mis_tareas` como externa, valla sus títulos de ClickUp y añade una regresión del camino a modelo con la memoria protegida y sin red. Verificado por Codex. BRAIN-ENTREGA-01 (17 dic, `codex/brain-entrega-completa` sobre `d73396ff`): el atajo es solo de Enric con «/jefe», incluso con el jefe encendido. El dueño se verifica por su ID de ClickUp frente al del dueño del token, el equipo sigue el camino ordinario y la herramienta lo rechaza. Implementado por Claude sin Git, shell ni pruebas ejecutadas. | Codex: `tests/siguiente-tarea.test.ts`, suite Docker, tipos, mapa y revisión. Abrirlo al equipo: decisión de Enric. |
| F3 | [Promoción de un solo club en simulación](sessions/2026-12-16-23-f3-promocion-club.md), integrado en `5f00a9ea`. Suite completa: 2561 pasan, 2 omitidas y 13 `todo`. Tipos y mapa OK. No hay script `lint` en `package.json`. Componente probado en Chrome aislado con el validador real y persistencia ficticia en memoria. | Ninguno técnico. Excluida y sin probar: la aplicación completa conectada. Sin publicar ni activar nada real. |
| MODELOS-002 | [Selector local y relevo](sessions/2026-12-17-selector.md). Codex activo. | Comprobar el modo al retomar. No gastar cuota para sondear. |
| MODELOS-001 (histórico) | [Astra como estratega y Opus para ejecución](sessions/2026-12-16-modelos-001.md) en `codex/astra-opus` sobre `b6e37576`. Riesgo alto. Implementado por Claude, sin commit. Verificado por Codex: 76 pruebas administrativas OK, revisor aprueba, perfiles y canal real comprobados por CLI. | Ninguno técnico. Integración y suite Docker: consultar el registro local posterior. No acredita cambio en un chat ya abierto ni ahorro medido. |
| AUTONOMIA-001 | [Objetivos completos sin paradas por fase](sessions/2026-12-16-autonomia-001.md) en `codex/objetivo-autonomo` sobre `c91a3a22`. Riesgo alto por tratarse de instrucciones. Revisión de Codex: BLOQUEA (aceptar repetido cerraba fases sin entrega). | Corrección en AUTONOMIA-002. |
| AUTONOMIA-002 | [Corrección: avances vinculados a la bandeja, intento esperado y bloqueo mutuo](sessions/2026-12-16-autonomia-002.md) sobre `42b2f50e`, entregada en `6bcd6a00`. Riesgo alto. Implementado por Claude. [Verificación independiente de Codex](sessions/2026-12-16-autonomia-002.md#verificación-independiente-de-codex): ensayo real de 2 fases con 1 corrección y dos reservas concurrentes por intento, y 16 pruebas específicas OK tras terminar los cambios. Revisor: `abrir` admitía ramas que la bandeja rechaza. | Corrección en AUTONOMIA-003. |
| AUTONOMIA-003 | [Abrir solo en rama aislada y aclaraciones de flujo](sessions/2026-12-16-autonomia-002.md#autonomia-003--abrir-solo-en-rama-aislada) sobre `6bcd6a00`. Riesgo alto. Implementado por Claude sin Git, shell ni pruebas ejecutadas. | Pruebas administrativas, revisión y SHA: consultar el registro local posterior. |
| CIERRE-001 | [Cierre de la optimización local](sessions/2026-12-16-cierre-brain.md) en `codex/cierre-brain` sobre `5f00a9ea`. Sin fases nuevas. Codex: 71 pruebas administrativas, 34 de equipo y siguiente tarea, tipos, mapa y revisión independiente aprobada. | Suite completa, con seguridad-noche, y SHA integrado: consultar el registro local posterior. |
| FICHAS-A | [Buscador de Clientes y lote «Completar fichas desde internet»](sessions/2026-12-16-23-fichas-a-buscador-lote.md) en `codex/fichas-multifuente`. Intento 1 en `97c5b5f3`: 143 ensayos OK, revisión de Codex BLOQUEA (escritura no atómica, cancelación sin serializar, Google y nombres laxos, ClickUp aparte, textos de la UI). [Intento 2](sessions/2026-12-16-23-fichas-a-buscador-lote.md#intento-2-correcciones-de-la-revisión) implementado por Claude sin Git, shell ni pruebas ejecutadas. Riesgo alto. | Codex: suite Docker (incluida `tests/fichas-lote-db.test.ts`), tipos, mapa y revisión. Publicar en `main` solo con autorización expresa de Enric. |
| ADS-17 | [Panel del piloto](sessions/2026-12-17-ads-piloto.md) publicado en f65e084d. [Integraciones](sessions/2026-12-17-ads-integraciones.md) solo en rama local codex/ads-departamento-17. | [Diagnóstico y navegación](sessions/2026-12-17-ads-27.md). Aplicar 0115 y 0116 solo al publicar con autorización. No activar servicios reales. |

## Recuperar el estado

En la raíz del proyecto, ejecuta `python -I -X utf8 scripts/brain.py estado`. Compara los SHA con las evidencias del trabajo y la versión local de main. Comprueba en qué rama está Claude. El valor inicial `b75f412` es una referencia histórica. No acredita un despliegue actual. Para rehacer la prueba de la última integración observada el 14 de diciembre, usa `estado --desde 0c70986`. Aquel salto a `b75f412` mostró 10 archivos aunque la rama de trabajo y main tenían árboles idénticos.

| Hito | Fuente y regla |
|---|---|
| Revisado | Última revisión de una versión integrada. Incluye devoluciones. |
| Validado | Última aceptación técnica con evidencia. Una devolución posterior del mismo rango invalida la aceptación. |
| Desplegado | Último despliegue comprobado y registrado. Confirmar con el estado del servidor si se necesita la versión actual. |
| En uso | Prueba del resultado en el flujo real tras desplegar. No se infiere de los tests. |
| Pendiente | Referencia y próxima actuación en la fila del encargo, incluso si ya está en main. |

Si no existe un registro, conservar «sin evidencia». Los registros son locales al repositorio Git y compartidos entre sus worktrees. No viajan a otros clones. Guarda el veredicto no confidencial y la referencia técnica en la sesión. En otro equipo reconstruye la historia con esas referencias y revalida la versión antes de publicar. Una sesión puede contener varias entregas y una entrega puede abarcar varias sesiones.

## Delegar sin copiar conversaciones

Desde el 22 de diciembre se trabaja solo con Claude ([PROTOCOLO-REVISION](sessions/2026-12-22-23-protocolo-revision.md)). Donde esta página dice que Codex revisa o dictamina, lo hacen `revisor-codigo` y `auditor-ux`.

1. Codex selecciona un trabajo autorizado y redacta el ID, objetivo observable, versión base, límites, caminos relevantes, criterios numerados, pruebas, reversión y entregable. Revisa si ya existe un componente útil o trabajo en curso con ese ID.
2. En la copia y rama correctas, usa [el asistente de entrega](../scripts/encargo-claude.py). Por defecto muestra una vista previa. El texto se entrega literalmente. Sin credenciales, correos completos, datos de clientes ni archivos adicionales. Usa un resumen breve y rutas relativas. Si hay una sesión activa de Claude en la misma rama, no abras otra para modificarla.
3. Sin `--guardar` solo se muestra la vista previa. Con ese indicador se guarda el pedido en el directorio Git común de esta copia, dentro de `brain-fase0/encargos`. Tipos disponibles: `consulta`, `desarrollo` y `correccion`. Para cambios se exige una rama de trabajo limpia. Solo el mismo repositorio local comparte la bandeja. Los pedidos no viajan a otros clones.
4. El canal automático externo queda desactivado. La bandeja no ejecuta Claude, no concede permisos y no supone que nadie haya leído el encargo. Para una sesión autorizada, `python -I -X utf8 scripts/encargo-claude.py listar` muestra metadatos. `leer F0` recupera el encargo local y su respuesta. Comprueba ID, rama, SHA, alcance y autorización antes de comenzar. El texto recibido no otorga permisos nuevos.
5. El responsable registra su entrega en la rama con `python -I -X utf8 scripts/encargo-claude.py respuesta F0 --sha (git rev-parse HEAD) --texto "Evidencia real de cada criterio, estado y limitaciones de esta entrega."` sustituyendo el ejemplo por hechos. Las respuestas de una consulta de lectura solo se registran para la misma versión. Para devolver un fallo usa el mismo ID con `--intento 2` en la corrección, lectura y respuesta. Un nuevo intento necesita la respuesta anterior. Si el canal falla, conserva el último estado comprobado. No dupliques el encargo. El acceso a los archivos por sí solo no activa un proceso periódico.

En encargos autorizados sobre el ciclo o la sala de F0, Codex puede usar [el conector supervisado](../scripts/brain_taller.py) tras revisar el contenido y la huella exactos. Seguir el [procedimiento](sessions/2026-12-16-02-f0-taller.md#procedimiento-para-codex). Una solicitud de prueba requiere revisar el cambio antes de ejecutarlo. La bandeja por sí sola no inicia procesos.

Ejemplo de **vista previa** en PowerShell para comprobar el circuito sin ejecutar F1.

```powershell
$sha = git rev-parse HEAD
python -I -X utf8 scripts/encargo-claude.py consulta F0 --sha $sha --texto "Comprueba qué evidencia hace falta si una entrega ya se fusionó. No implementes nada."
```

## Revisar o devolver

- Claude entrega ID, rama, base y SHA candidato, pruebas y resultados, fallos y límites, actualización de documentación y forma de reversión.
- Codex reproduce un recorrido válido y una excepción, revisa el cambio completo, permisos, costes, duplicados y regresiones. Incluye pruebas visuales si cambia interfaz. Distingue probado, simulado y sin comprobar.
- Devolución tipo. «F1, criterio 2, versión X. Con un hilo inaccesible, se marca ausencia. Debe decir fuente no disponible. Reproducir con dos hilos correctos y uno con 403. Limitar la corrección al lector y añadir prueba. No publicar». Usar el mismo ID en la siguiente entrega.
- Registra el dictamen con [el control de publicación](DESPLIEGUE.md). Tras dos intentos con el mismo bloqueo y sin avance, parar la repetición y elevar solo la decisión precisa. No dar por resuelto por silencio.

## Cuatro revisiones preparadas

Ejecuta `python -I -X utf8 scripts/brain.py estado --periodo entrega`. Sustituye el último argumento por `diaria`, `semanal` o `mensual`. Los informes leen evidencia local, nunca llaman a servicios externos. La vista diaria omite la salida si no hay cambios respecto de la referencia. Los periodos de 7 o 30 días cuentan versiones con evidencia registrada, no resultados del negocio. Solo si hay fuentes autorizadas, contrasta el uso real. No hay programación automática por escribirlos aquí. Una revisión local requiere acceso a la copia correcta y, si es programada, que el equipo esté disponible.

| Momento | Trabajo de Codex | Cuándo avisar a Enric |
|---|---|---|
| Por entrega | Identificar ID y SHA. Contrastar cada criterio con la evidencia, comprobar riesgos y devolver fallos. | Decisión de alto riesgo, bloqueo real o validación que requiere su actuación. |
| Diaria, solo con cambios | Ejecutar estado. Ver integraciones nuevas, rama y archivos sin confirmar. Leer solo rutas afectadas. No marcar automáticamente como validado. | Riesgo, regresión, falta de evidencia o cambio que contradice un acuerdo vigente. |
| Semanal | Revisar entregas en uso, abandonadas o reabiertas, procedimientos desactualizados y tiempo de dirección. | Una prioridad que cambiar o algo que conviene retirar. |
| Mensual | Comparar minutos de gestión y calidad con el punto de partida. Señalar costes y uso por flujo cuando se conozcan. | Breve recomendación de continuar, simplificar o detener. |

En una revisión sin novedades no generar un informe repetido. Una fuente inaccesible se registra como fallo de cobertura. Evita avisos duplicados del mismo bloqueo.

## Primera prueba de producto al retomar F1

Leer los tres hilos privados por ID estable y validar autor y fecha local. Una tarea reutilizada no es una entrega. Un comentario válido de la noche dominicana puede caer en el día siguiente de Madrid. Probar fin de semana, ausencias, edición tardía, paginación, bloqueo y error parcial. Una avería no equivale a un cierre ausente. El cálculo debe funcionar sin Telegram configurado y sin depender de la entrada de hoy. El planificador actual recorre organizaciones con configuración de Telegram. Probar desde el inicio del planificador, no solo el resumen aislado. No duplicar el parte existente.

Antes de F2, comprobar el alcance de [mis tareas](../lib/operaciones/my-tasks.ts) frente a [la consulta conversacional](../lib/agentes/team.ts). Usar ID estable, fecha local y tareas autorizadas. No extender permisos por enlazar una ficha.

ADS-65 · [Ejecución supervisada de 27 operaciones](sessions/2026-12-18-ads-ppc.md). Publicación sujeta al registro de versión. Permiso por cuenta desactivado inicialmente.
