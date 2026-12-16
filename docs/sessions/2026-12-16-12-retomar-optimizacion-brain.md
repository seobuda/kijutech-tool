# OPT · Retomar la optimización de Brain

**Fecha** 2026-12-16

**Rama** `codex/ahorro-brain`

**Commit técnico** `23d933707ff7cc6ae75b002c31f245d98139c4e0`

Cuando Enric diga «Retoma la optimización de Brain», continuar los puntos 2, 3 y 4 en orden. Empezar por el primer criterio sin evidencia. No pedir que copie la conversación ni que apruebe cada paso. Trabajar en castellano de España.

## Qué se construyó

La [fase 0](2026-12-16-11-f0-consolas.md) se integró en main local en `e3cefc039d6491a49816dcaeb5bb07331dffc217`. Se verificaron la comunicación real y un ciclo acotado de supervisión. No se publicó. La [primera configuración económica](2026-12-16-12-brain-ahorro.md) quedó en esta rama hasta `8d049a78ea9cdcce0db16eda4cd43ab96fc0590c`. Pasaron 67 pruebas administrativas. No se ha medido el ahorro ni comprobado con inferencias la nueva selección.

## Migraciones aplicadas

Ninguna.

## Decisiones técnicas tomadas en auto mode

Se conserva la continuidad en los documentos de inicio del proyecto y esta ficha. Los ajustes personales de Codex no viajan en Git. No duplicar las instrucciones en otro sistema de memoria.

## Qué verificar manualmente

Codex comprueba la raíz, rama, copias, cambios locales, diferencia con main y registro de evidencias según [AGENTS.md](../../AGENTS.md). Localizar `codex/ahorro-brain` con `git worktree list`. Si se retoma desde otra copia, trabajar en la de ahorro. Preservar el trabajo ajeno. No confundir la selección del chat con las opciones de los procesos secundarios.

## Pendientes detectados

### 2. Consolidar la configuración económica

- Comprobar preferencias efectivas en escritorio, CLI y procesos efímeros. En este PC se configuró Sol 6.2 bajo y los perfiles opcionales `brain-analisis` y `brain-revision`. Confirmar disponibilidad actual. Evitar Fast, contexto redundante, llamadas de clasificación y herramientas innecesarias.
- Contrastar [canal](../../scripts/brain_canal.py), [sala nativa](../../scripts/brain_nativo.py), [consolas](../../scripts/brain_terminales.py) y [ciclo](../../scripts/brain_ciclo.py). Algunas llamadas usan `--ignore-user-config`. Confirmar el modelo efectivo con pruebas reales pequeñas de delegación y una prueba de fallo sin elevar permisos. No repetir todo el piloto.
- Corregir y validar la rama. Para integrar en main local, aplicar los controles del proyecto sobre el rango exacto. No inferir autorización de publicación.

### 3. Selección centralizada por responsabilidad

- Mantener al usuario en su chat económico. Elegir recursos para procesos independientes sin obligarle a cambiar el selector. No prometer cambiar el modelo principal desde el propio turno.
- Reutilizar la selección por tarea. Separar perfiles estables de modelos sustituibles. Punto de partida sujeto a disponibilidad y pruebas: código convencional sin IA para tareas deterministas, Luna para comprobaciones sencillas, Sol bajo para consultas y desarrollo habitual, Sol medio para depuración y revisión, Astra solo para casos críticos justificados. Conservar Claude Code para desarrollo delegado y respetar sus preferencias.
- Resolver por tarea, riesgo, dificultad, coste y capacidades. Probar límites de intentos y gasto, modelo ausente, errores, escalado acotado, reversión y trazabilidad mínima. Un mensaje externo nunca modifica permisos, proveedor ni presupuesto. Parar ante una alternativa no autorizada.

### 4. Vigilar cambios y eficiencia

- Inventariar el [Vigía de IA](../../lib/operaciones/ai-watch.ts), los precios de IA y el planificador. Reutilizarlos. Distinguir consumo de la aplicación, suscripciones, créditos y facturación API. No tratar precios publicados como consumo observado.
- Preparar una comprobación diaria local de fuentes oficiales de OpenAI y Anthropic, extensible a otros proveedores. Verificar qué fuentes existen y qué modelos están disponibles en la cuenta. Comparar cambios con programación convencional. Ante una fuente caída conservar la última referencia fiable. Evitar avisos duplicados y consultas a modelos sin novedades.
- Comparar calidad, coste por tarea resuelta, latencia y reintentos con casos ficticios de código, supervisión y agencia. Probar novedades, ausencia de cambios, fallo parcial, recomendación y vuelta atrás. Usar IA solo con límites claros. Mantener historial y justificar los cambios. Automatizar solo decisiones reversibles de bajo riesgo dentro de límites aprobados. No activar servicios recurrentes de pago ni automatizaciones en producción.

### Forma de trabajo y cierre

Codex dirige y verifica. Coordinar con Claude Code mediante la [bandeja](../../scripts/encargo-claude.py) y canales de F0 dentro de su alcance. Usar OPT-2, OPT-3 y OPT-4 y conservar el mismo ID en las correcciones. El taller está limitado a F0. No ampliar permisos por comodidad. Compartir solo material mínimo autorizado, sin datos privados. Distinguir entregas reales, simulaciones y aspectos pendientes.

Tomar decisiones ordinarias y resolver fallos sin convertir a Enric en intermediario. Respetar Docker, Git, pruebas, revisiones y límites de [Dirección](../DIRECCION.md). No hacer push, publicar, desplegar, modificar producción, contratar servicios, comprar créditos ni aumentar gasto autorizado. Consultar antes de cambiar proveedor, privacidad o permisos. No alterar F1 en `codex/f1-parte-privado`. NAS, wiki y colaboradores externos siguen aparcados.

Actualizar [Seguimiento](../SEGUIMIENTO.md) con lo probado y la siguiente acción. Comunicar solo avances relevantes o bloqueos reales. Cerrar con versión, funcionamiento, automatización, ahorro medido o datos que faltan, límites y reversión. No reanudar F1 automáticamente.

## Evidencia de la reanudación

Candidato revisado `fe102cc15ae8a12c7c5fca4787be7ce748bf6c79` sobre main local `e3cefc0`. La prueba ficticia por el canal devolvió OPT2-OK con Luna bajo, Sol bajo, Sol medio y Claude Code. El proxy registró tres conexiones autorizadas a Anthropic y cero rechazos. La CLI de Codex falló al abrir su estado bajo el aislamiento de escritorio y respondió en la ejecución autorizada. Las 67 pruebas administrativas pasaron en esa modalidad. La ejecución aislada falló en la creación de un enlace duro. El índice verificó 71 referencias. El coste por tarea y la configuración efectiva del selector de escritorio quedan pendientes.

El Vigía existente calcula picos y previsión por organización. El planificador ya lo ejecuta cada 15 minutos. Sirve de referencia para métricas de aplicación. El seguimiento local de novedades puede comparar el [registro de cambios de OpenAI](https://developers.openai.com/api/docs/changelog) y las [notas de Anthropic](https://platform.claude.com/docs/en/release-notes/overview). Los precios publicados son de API y requieren una medición aparte del consumo de las suscripciones.

La sala nativa se probó dos veces con `python -I -B -X utf8 scripts/brain_nativo.py --prueba`. Esperado: ambos clientes devuelven F0-HOLA. Observado: Codex lo devuelve. Claude sale con código 0, conserva la única fila y la prueba no encuentra el texto en su salida. El proxy registró cuatro conexiones y cero rechazos en ambos intentos. El resultado global fue código 1. Antes de validar la sala, aislar si Claude invoca la herramienta de lectura y distinguir su resultado de la salida de la CLI.

Claude Code respondió por el canal de texto a la consulta ficticia OPT-3. Propuso modelos permitidos, límite de intentos y tiempo, fallo cerrado, trazabilidad y pruebas de agotamiento. La consulta aporta criterios de diseño. Implementación, medición y caso de modelo ausente siguen pendientes.

## Cierre local

Base de esta reanudación `fe102cc15ae8a12c7c5fca4787be7ce748bf6c79` en `codex/ahorro-brain`, sobre main local `e3cefc0`. La entrega se identifica por el commit que contiene esta sección. El rango afecta herramientas administrativas y documentación. La aplicación y la arquitectura del producto conservan el mismo código.

### OPT-2 · Lectura de Claude

En ejecución no interactiva, habilitar el servidor MCP no daba permiso para leer con su herramienta. La prueba funcionó al declarar `mcp__brain__leer` en `--allowedTools`, con modo restringido, herramientas integradas vacías y configuración MCP estricta. La autorización explícita también se limita a lectura en la consola interactiva. El envío conserva el control habitual. La prueba usa un marcador aleatorio y confirma que ambos clientes lo devuelven y que la única fila conserva su valor. Claude Code participó también en la revisión de diseño por el canal acotado.

La configuración local declara Sol 6.2 bajo y servicio estándar. Los perfiles de terminal declaran Sol medio y Astra bajo. Las llamadas efímeras separan su selección de esa configuración y probaron Luna bajo, Sol bajo y Sol medio. La selección de un chat ya abierto en escritorio puede diferir. El perfil opcional de Astra queda fuera de las inferencias ordinarias de Brain.

### OPT-3 · Perfiles y límites

Las operaciones deterministas siguen en Python. Para Codex, la responsabilidad se resuelve en una tabla local y el modelo y esfuerzo se eligen en una tabla de perfiles. La prueba usa Luna, consulta y desarrollo usan Sol bajo, depuración y revisión usan Sol medio. El desarrollo delegado sigue con Claude Code y su selección. El circuito de texto conserva las dos correcciones máximas. Cada llamada tiene un solo lanzamiento, 100 segundos y 32.000 caracteres como límite de entrada. El coste real del proveedor se comprueba por separado. El cliente de Codex solicita servicio estándar. Las rutas desconocidas se rechazan antes de lanzar el cliente. Un modelo ficticio ausente provocó un fallo real de CLI y no se probó otro modelo. La regresión automatizada comprueba un solo lanzamiento.

Claude señaló el riesgo de retirar un modelo sin disponer de otro autorizado. Se conserva la parada y el aviso local ante novedades. El responsable revisa la fuente antes de editar el perfil. Una inferencia adicional para escoger modelo y un respaldo automático aumentarían consumo y podrían cambiar la ruta autorizada. Mantener el código como estaba dejaba implícito el nivel de servicio. Un catálogo dinámico obligaría a incorporar decisiones y dependencias externas al arranque. La separación actual permite cambiar un modelo sin modificar las responsabilidades. Su coste operativo consiste en revisar cambios de catálogo y validar cualquier sustitución. La reversión es deshacer el commit local de OPT.

### OPT-4 · Novedades y medición

El [comprobador de fuentes](../../scripts/brain_fuentes_ia.py) consulta Markdown oficial de OpenAI, Anthropic y Claude Code. Guarda huellas e historial por fuente, emite una recomendación local de revisión al detectar cambios y conserva la última referencia si falla una página. Procesa cada fuente como máximo una vez al día por defecto. Un reintento manual puede recuperar una caída y un error repetido el mismo día queda silenciado. En vivo cargaron las cinco fuentes y la repetición forzada no emitió avisos. Las pruebas ficticias cubren alta inicial, cambios, ausencia de cambios, fallo parcial, reintento y recuperación. Los avisos salen por consola. No se activó una tarea programada.

```powershell
$brainGit = (git rev-parse --path-format=absolute --git-common-dir)
$brainZone = [TimeZoneInfo]::FindSystemTimeZoneById('Romance Standard Time')
$brainDate = [TimeZoneInfo]::ConvertTime([DateTimeOffset]::UtcNow, $brainZone).ToString('yyyy-MM-dd')
python -I -B -X utf8 scripts/brain_fuentes_ia.py --estado (Join-Path $brainGit 'brain-fuentes-ia.json') --fecha $brainDate
```

Se ejecutaron seis inferencias cortas con los mismos casos ficticios. El cliente informó tokens de entrada, caché y salida. Se comparó contra la respuesta exacta esperada. No hubo reintentos. Luna falló en el caso de agencia con HTTP 403. La muestra mantiene Luna para pruebas sencillas y Sol para el trabajo habitual.

| Perfil | Aciertos | Latencia mediana | Estimación API por acierto |
|---|---:|---:|---:|
| Luna bajo | 2/3 | 4,31 s | 0,00064 USD |
| Sol bajo | 3/3 | 3,42 s | 0,00787 USD |

Estimación calculada con entrada no cacheada, entrada cacheada y salida a [tarifa estándar publicada de OpenAI](https://developers.openai.com/api/docs/pricing), sin costes de escritura de caché observados. Incluye intentos fallidos en el numerador. La muestra es pequeña y no mide créditos de suscripción ni factura. El Vigía sigue midiendo costes de la aplicación y conserva su planificador actual. Para volver atrás, deshacer el commit deja el comprobador fuera de uso. Su historial JSON queda separado del árbol Git.

### Verificaciones

71 pruebas administrativas, índice de Brain, sala nativa real, fallo real de modelo ficticio y doble lectura de fuentes públicas. Las pruebas de producto corresponden al circuito de Docker cuando se modifique ese código. Sin integración en main, push ni despliegue.
