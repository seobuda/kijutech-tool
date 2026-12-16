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
