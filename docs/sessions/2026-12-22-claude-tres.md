# Tres Claude y Codex

Objetivo CLAUDE-TRES, base `e50e3cd6e9544fd6802b0691ca5d2d5962cda5b5`, rama `codex/ads-v2`. Enric autoriza tres Claude y trabajo de Codex en paralelo para continuar el rediseño. Riesgo alto de coordinación; corrección local, sin publicación.

## Diagnóstico

Los dos encargos de Mes anteriores terminaron sin entrega porque el proxy local rechazó `platform.claude.com:443`. No eran avisos de cuota: la detección de cuota tiene otro recorrido y no se activó. La [documentación oficial de red de Claude Code](https://code.claude.com/docs/en/network-config#network-access-requirements), consultada el 22 de diciembre, identifica ese host como necesario para intercambio, renovación y revocación OAuth, también en cuentas claude.ai. Las opciones de desactivar tráfico no esencial ya estaban activas.

Codex añade el destino exacto al túnel, que conecta al host seleccionado de la lista cerrada. Se mantienen los rechazos, sin comodines ni salto del proxy, sin inspeccionar credenciales y sin ignorar rechazos al aceptar una respuesta. Se exige CONNECT con HTTP/1.0 o HTTP/1.1 en el puerto 443. La alternativa de volver a ejecutar sin cambiar nada no resuelve el defecto; desactivar el proxy o aceptar respuestas tras rechazos no se utiliza.

Las reservas pasan de dos a tres manteniendo transacciones SQLite, exclusividad de ámbito desconocido, sesiones distintas, detección de archivos/ancestros compartidos, cuota y modo. El cuarto encargo se rechaza; una plaza liberada puede reutilizarse. Las pruebas incluyen tres procesos reales con transporte ficticio, encaminamiento simulado de ambos hosts y rechazo de nombres engañosos, otros puertos y métodos. No se hace ninguna llamada externa desde las pruebas administrativas.

Revisión independiente por lectura de los cuatro archivos de coordinación: aprobada. La primera batería administrativa ejecutó 122 casos: 120 aprobados, un error por impedir Windows crear un enlace duro en el sandbox y una omisión por enlaces. Los dos archivos afectados se repitieron con permiso para sus repositorios temporales: 14 pruebas del taller y 25 de reservas aprobadas sin omisiones, incluidos enlaces y tres procesos simultáneos. Quedan acreditados los 122 casos entre ambas ejecuciones, no como una ejecución única. El índice comprueba 108 referencias.

## Ensayo real

Tres encargos oficiales de Mes se solaparon entre las 07:42:06.425 y las 07:42:18.479 UTC del 22 de diciembre: contrato, prueba del contrato y regresión. Las tres respuestas identifican `claude-opus-5-6`, con tres conexiones permitidas y cero rechazos cada una. Se recibieron y revisaron propuestas; no se presentan como tres procesos permanentemente activos. Los lotes posteriores reutilizan las plazas con propietarios de archivos disjuntos. El coordinador quedó implementado en `2314fa1614c52ee40fb6efc3febb3838e451099e`; el producto de Mes y sus validaciones tienen evidencia separada. No se publicó ni se enviaron datos privados a los encargos.
