# ADS-65 · Criterios de cierre del departamento

Base 319484a8. Última publicación comprobada 7105fb95. Un caso del catálogo no demuestra una acción disponible. [Cobertura por operación](2026-12-18-ads-cobertura.md) y [jornada](2026-12-18-ads-jornada.md).

| Resultado esperado | Evidencia necesaria para cerrar | Estado |
|---|---|---|
| Jornada dentro de Ads | Un piloto sin administración resuelve, escala y revisa sin ir a otra sección | Solicitudes internas y revisión de informe en local. Falta jornada autenticada con rol limitado |
| Recomendaciones | Cada detección enlaza una actuación pertinente o explica por qué requiere revisión | 15 prácticas distintas enlazables desde Planificación. Sin equiparar catálogo y reglas |
| API | Registrar aceptación, rechazo o incompatibilidad en cada operación aplicable | 18 ejemplos aceptados sin aplicar. Nueve borradores pendientes en Brain-LAB |
| Ejecución | Cambio autorizado, relectura, reversión o vía manual y comprobante | Alta pausada previa. Pendiente resto del ensayo |
| Resultado | Comprobar el cambio y su efecto a 1, 7, 14 y 30 días | Ventanas implementadas para resultados seguidos. Faltan observaciones |
| Aprendizaje | El junior recupera sus decisiones, motivos y efectos sin mezclar ejemplos con clientes | Parcial |
| Uso por junior | Probar permisos, casos vacíos, errores y escalado con perfil limitado | Pruebas automáticas parciales. Falta jornada autenticada |
| Pantallas | Revisar a 390, 1024 y 1440 px, teclado, retorno y desplazamiento | Pendiente |
| CRM | Ads filtra formularios por cuenta sin alterar otras asignaciones y comprueba etapas de cada embudo | Alta y reparto en local, sin recepción real |

## GoHighLevel por cuenta

Fases de apoyo de Opus 130 y 132. Codex integra pantalla, autorización, alta y pruebas con base aislada. La cuenta vinculada abre Integraciones desde la cabecera. La credencial cifrada sigue siendo única por cliente. Una segunda cuenta del mismo cliente reutiliza la subcuenta y selecciona sus propios formularios. No admite dos subcuentas distintas en la misma ficha.

El alta desde Ads exige un formulario de esa subcuenta. El filtro y la conexión nacen juntos antes de programar la descarga. El reparto conserva otras cuentas y formularios compartidos. Se bloquean listas incompletas, asignaciones huérfanas y retirada del último filtro desde la cuenta. Las conexiones anteriores sin reparto mantienen su comportamiento. Un formulario usado por SEO y Ads necesita evidencia de origen adicional. La campaña de respaldo no garantiza atribución.

Pruebas con datos sintéticos, red privada y proveedor simulado. No hay credenciales, contactos, mensajes ni campañas reales en esta entrega. No se ha publicado.

## Evidencia local

TypeScript y mapa visual correctos. 94 pruebas de GHL y arquitectura correctas. Batería de Ads y arquitectura con 2362 de 2364 al primer intento. Las dos discrepancias de navegación se corrigieron y se repitió el archivo entero junto con la vista por roles, ambos correctos. En navegador se midieron los tres estados renderizados con datos sintéticos a 390, 1024 y 1440 px, sin desbordamiento horizontal. Esta comprobación no incluye interacción hidratada ni la sesión de un usuario real.

## ADS-65 · Continuación desde 7a01571b

Opus aportó las fases pares 134 a 144 de guía, controles y pruebas. Codex integró la lógica de servidor, permisos, revisión y validación. Reparto por fases. No se midió consumo por modelo.

- Comprobar cambios solicita historial, estructura y métricas de una cuenta seguida y vuelve a evaluar reglas. Se limita a una solicitud por cuenta durante 15 minutos. El sondeo consulta el trabajo local. Se estima margen de 30 operaciones antes de empezar. Cada consulta queda sujeta al límite efectivo. Auditoría, términos y reconstrucción del plan conservan sus propios ciclos.
- Un cambio posterior en la campaña o sin campaña identificable pide revisar el historial. No demuestra aplicación. Medición de propuestas solo tras respuesta explícita. Los registros históricos no se borran.
- Solicitud interna desde incidencia, planificación o vinculación. Administración responde en Hoy. Para página caída puede revisar las propuestas de emergencia. Pedir la revisión no pausa campañas. Migración 0121 solo en base sintética. Aprobación del informe en Ads con comprobación del mensaje, permisos y contactos. Sin envíos reales.
- Producción observada con perfil administrador. 29 cuentas seguidas, 890 de 2500 operaciones, 79 de vigilancia, 745 diarias, 66 de fondo y ningún aplazamiento al consultar. La proyección repetía trabajo diario ya hecho. Se corrige en local sin aumentar el límite. Historial cada seis horas y pasada matinal. Métricas a las 06:30, 13:00 y 19:00 de Madrid. Estructura diaria y tras cambios. Vigilancia horaria entre las 7 y las 23 de la cuenta. Las mediciones no son tiempo real.
- En producción se observaron una campaña activa y cuatro pausadas en CentrosDym, y Brain-LAB pausada en entrenadorpersonaloriol. Sin escrituras en esta revisión. Recibo local previo de alta con tres recursos. El laboratorio temporal perdió su sesión y clave efímera. Requiere volver a conectar el cliente OAuth local con sus propios secretos. Permanecen las nueve dependencias de cobertura. Escrituras de producción desactivadas.
- Pruebas Ads y arquitectura en Docker, 2392 correctas en 138 archivos, TypeScript y mapa correctos. Tras las últimas correcciones se repitieron 176 pruebas en 14 archivos, TypeScript y el mapa, todo correcto. No acredita ejecución externa.
- Al final, revisar recorrido completo con rol junior. En vigilancia expresar el resultado de cada comprobación en lenguaje natural, sin mezclar una avería con «Bien». Cada oportunidad del resumen debe abrir su diagnóstico y acción concreta o explicar qué falta. Probar pérdida de cuota por ranking sin prescribir subir pujas sin diagnóstico. Verificar los selectores de fechas, mes y nivel, cambios sin guardar, teclado, retorno, scroll y anchuras 390, 1024 y 1440. Las medidas de producción corresponden a la versión anterior. Falta verificar la versión local hidratada.
