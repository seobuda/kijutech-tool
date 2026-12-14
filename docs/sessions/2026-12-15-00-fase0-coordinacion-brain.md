# F0 · Coordinación de entregas y contexto entre sesiones

**Fecha** 15 de diciembre de 2026, Europe/Madrid

**Rama** ops/fase0-coordinacion-brain

**Primer commit técnico** 5866990c5ad16ca06faa9748c41a61d71c9fd959

**Base** b75f412f2a4a90a1991abfee82a93669900076fa

**Estado** Candidato de riesgo alto. Falta revisión independiente del control de publicación en el proyecto principal. No publicado.

## Qué se construyó

- Entrada en [AGENTS.md](../../AGENTS.md) e importación explícita desde [CLAUDE.md](../../CLAUDE.md). El índice dirige a documentación y código sin duplicar todo el historial.
- [Dirección](../DIRECCION.md) para criterios y responsabilidades y [Seguimiento](../SEGUIMIENTO.md) para encargos, revisión y pruebas. Se corrigieron referencias operativas contradictorias. El reparto de plugins sigue abierto.
- Herramientas locales de Python sin dependencias externas. El estado separa versión integrada, rama y cambios locales. La bandeja guarda encargos y respuestas con ID e intento entre worktrees de un mismo repositorio. No hay envío automático.
- El control de publicación se ejecuta en el script local, antes de las pruebas y antes de subir. Comprueba el rango desde el marcador de versión del servidor, el SHA final y si se solicita migración. No sustituye a la protección de ramas ni autentica a personas.

## Migraciones aplicadas

Ninguna. No hay cambios en las tablas, rutas, pantallas, agentes de Brain, cuentas de clientes ni configuración de producción. El mapa de producto no tiene elementos funcionales nuevos.

## Decisiones técnicas y comprobaciones

| Criterio | Evidencia y límite |
|---|---|
| F0.1 · Recuperar contexto | Validación de enlaces locales y directiva de importación con `python -I -X utf8 scripts/brain.py indice`. Comprobar la carga real en una sesión nueva tras la integración. |
| F0.2 · Cambios fusionados | La comparación desde 0c70986 hasta b75f412 recuperó diez archivos. La comparación de la rama incorporada con main estaba vacía. |
| F0.3 · Control de publicación | Casos aislados de riesgo, migración, aprobación incompleta, cambio de versión, devolución, nueva base y registro ilegible. Comprobación estática del contrato del script. |
| F0.4 · Intercambio | Ensayo local con repositorios sintéticos. Encargo, entrega y devolución con el mismo ID. Un mensaje no valida una entrega. |
| F0.5 · Continuidad | Informes por entrega, diario, semanal y mensual disponibles bajo demanda. Sin calendario activo. |

En la revisión de la rama se reprodujeron tres fallos y se añadieron pruebas de regresión. Una observación de publicación no levanta una devolución. La evidencia de uso exige el mismo rango y modo de migración. Una respuesta de solo lectura solo se admite para el commit consultado. El identificador de la entrega completa se comprueba con Git en la rama candidata.

Pruebas reproducibles con `python -I -B -X utf8 scripts/test_brain.py`. Se usaron repositorios temporales, sin abrir conexiones a producción ni enviar mensajes del equipo. No se firmó ninguna aprobación de la versión candidata.

Una consulta mínima de terminal recibió respuesta de Claude. El intento posterior de revisión por el canal externo quedó bloqueado por la revisión automática debido a una conexión de telemetría no autorizada. Se retiró el envío de la herramienta de entrega. No volver a intentarlo sin aclarar el destino y el permiso. Ninguna conclusión equivale a una revisión de Claude del cambio completo.

## Qué verificar en el entorno de integración

- Revisar la diferencia completa entre la base y el candidato, verificar la rama activa y repetir las pruebas administrativas. El registro compartido de esta copia es local y no se distribuye con el código.
- Antes de publicar, probar la sintaxis de Bash y el script con un entorno simulado sin credenciales ni servidores reales. El entorno de esta sesión no permitió iniciar Git Bash ni acceder a Docker. Quedan pendientes el mapa y la batería del producto en contenedor. No lanzar el despliegue como prueba.
- Verificar la política del repositorio y las aprobaciones para la versión final. Confirmar la carga del índice con una sesión limpia de cada herramienta autorizada. Comprobar por separado si la conexión de Claude se puede utilizar sin transmitir datos a destinos no autorizados.
- Reversión antes de integrar. Conservar main intacta y dejar sin fusionar la rama. Si ya se integró, revertir los cambios mediante una entrega revisada, sin borrar evidencia. La recuperación de producción existente sigue disponible.

## Pendientes detectados

Continuar en [Seguimiento](../SEGUIMIENTO.md). No iniciar F1 como efecto de esta entrega. El índice no activa automatizaciones, no comunica agentes por sí solo ni otorga permisos.
