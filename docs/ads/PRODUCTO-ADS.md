# Producto · Google Ads

**Documento vivo.** Para quién es el módulo Google Ads, qué pregunta responde cada pantalla y cómo se trabaja con él.
Creado el 1 dic 2026 (Product Architect, fase A) a partir de la auditoría `docs/ads/AUDITORIA-UX-2026-12-01.md` (R4) y del
informe `docs/ads/INFORME-FASE1-PRODUCT-ARCHITECT.md`. No describe cómo funciona por dentro (eso es
`docs/ads/DISENO-TECNICO-ADS.md` y `docs/ESTADO.md`).

## Gobierno de este documento

| | |
|---|---|
| **Es fuente de verdad de** | El «para qué»: personas, preguntas operativas, flujos de trabajo y lo que no se debe perder |
| **Manda sobre él** | Lo que diga Enric y lo que observe la gestora usando la herramienta. El código manda sobre lo que hay; este documento, sobre lo que se busca |
| **Lo actualiza** | Quien construye, cuando cambia un flujo o aparece una pantalla nueva; el agente `arquitecto-producto` propone el texto |
| **Cuándo** | Al cambiar un flujo de trabajo, al añadir una pantalla y tras escuchar a quien la usa |
| **Registrar o retirar** | Un flujo que deja de existir no se borra: se marca «retirado el AAAA-MM-DD» con el motivo |

## 1. Qué es y qué no es

- **Es** una herramienta que vigila las cuentas de Google Ads de la agencia, avisa por excepción, explica el porqué y
  prepara el trabajo de la gestora (revisión, términos, cierre de mes, informe al cliente).
- **No es** una réplica de Google Ads: el detalle de campañas, grupos y anuncios se mira allí («Abrir Google Ads»).
- **No cambia nada en Google Ads sin que una persona lo confirme.** Las escrituras que existen (negativas, pausa propuesta)
  están apagadas por defecto y pasan por «Preparar» y «Confirmar».
- **Honesta con el dato**: lo no comprobado no se pinta como bien; lo estimado se dice que lo es.

## 2. Para quién

| Persona | Rol en la herramienta | Uso | Qué necesita |
|---|---|---|---|
| **Gestora** (consultora PPC) | `edit` | A diario, varias veces | Qué hacer ahora y en qué cuenta; comprobar sin salir; preparar la revisión, los términos y el informe |
| **Dueño** (Enric) | `admin` / `super_admin` | Supervisa, aprueba, configura | Qué pide su decisión; cómo va la cartera; si los avisos sirven; conectar cuentas y encender avisos con seguridad |
| **Lector** | `view` | Ocasional | Ver sin poder romper |

Escala: unas 25 cuentas de negocios locales y dos personas. Lo que añade configuración pensada para equipos grandes no
encaja (informe §7).

## 3. Pantallas y la pregunta que responde cada una

El mapa de rutas completo, comprobado contra el código, está en `ARQUITECTURA-INFORMACION-ADS.md` §2.

| Pantalla | Pregunta | Quién | Acciones |
|---|---|---|---|
| Hoy | ¿Qué pide atención ahora, en qué orden, y de cuándo son los datos? | gestora, dueño | Responder al hallazgo, aprobar tareas, «Solo lo mío» |
| Hallazgo | ¿Por qué pasa, qué se descartó, qué no se pudo mirar? | gestora | Responder, puntuar el diagnóstico, apuntar un hecho del cliente |
| Diagnóstico de caídas | ¿Acierta lo bastante para encenderlo? | dueño | Puntuar, encender, calendario |
| Cartera | ¿Cómo va cada cuenta y cuál abro primero? | gestora, dueño | Buscar, filtrar, ordenar |
| Cuenta · Resumen | ¿Qué toca en la revisión de esta cuenta? | gestora | Responder hallazgos, auditoría, marcar revisada |
| Cuenta · Datos | ¿Es verdad lo que dice el hallazgo? ¿Qué pasó tal día? | gestora | Periodo, campaña, comparar, CSV |
| Cuenta · Términos | ¿Qué búsquedas excluyo esta semana? | gestora | Aprobar grupos, aplicar con confirmación |
| Cuenta · Planificación | ¿Dónde hay margen y qué le argumento al cliente? | gestora, dueño | Responder propuestas, experimentos |
| Cuenta · Mes e informe | ¿Cómo cerró el mes y qué le cuento al cliente? | gestora | Cerrar mes, editar informe, pasar a aprobación |
| Cuenta · Acuerdo | ¿Cuál es el CPL máximo y el presupuesto pactados? | dueño, gestora | Borrador, pactar versión |
| Leads | ¿Qué contactos acaban siendo clientes? | gestora, admin | Marcar leads, lista semanal |
| Aprendizaje | ¿Qué avisos sirven y qué acciones funcionaron? | dueño | Aprobar un umbral más callado |
| Ajustes y subpáginas | Conexión, descarga, cuentas, umbrales, avisos, escrituras | admin, super_admin | Configuración |

## 4. Flujos de trabajo

1. **La mañana (gestora, 10-15 min):** Hoy → responder lo urgente y lo vencido → decidir los 5 primeros «por decidir» →
   aprobar tareas → si un hallazgo lo pide, «Ver estos datos» (Datos de esa cuenta) o «Abrir Google Ads».
2. **Revisión periódica de una cuenta (gestora):** Cartera → la cuenta con la revisión vencida → Resumen (guion de 7 puntos)
   → Términos si hay lote → «Marcar revisada». Aquí duele hoy perder el nombre y el número de la cuenta al cambiar de
   sub-pestaña (P1).
3. **Términos de la semana (gestora):** Hoy (banda de lotes) o la cuenta → Términos, vista «Lote» (la de por defecto) →
   aprobar grupos y excepciones → copiar para pegar en Google Ads o «Aplicar» con «Preparar» y «Confirmar», todo en la
   misma vista y en ese orden. Fuera del flujo diario: «Explorar» (fragmentos que la regla no propone y el enlace a todos
   los términos en Rendimiento) y «Listas y estado» («no ofrece», protegidos, de cuándo es el lote y «Rehacer el lote»).
4. **Cierre de mes (gestora, con aprobación):** la cuenta → Mes e informe, vista «Cierre» → cerrar mes (y la propuesta de
   presupuestos) → vista «Informe al cliente» → editar el informe → pasar a aprobación. Cambiar de vista con el informe o
   el cierre a medio escribir avisa antes de salir.
5. **Leads (gestora):** Leads → el cliente → marcar los leads de la semana → lista semanal.
6. **Poner a punto los avisos (dueño):** hoy cruza Ajustes, Aprendizaje y Hoy, con dos «Calibración» y dos «Vista
   previa» distintas (P3). Pendiente de reorganizar tras la sombra.
7. **Conectar una cuenta real (dueño, una vez):** Ajustes → Conexión con Google → elegir cuentas → Día de la cuenta real.
   El estado vacío de Hoy todavía remite al método antiguo (P12).

## 5. Lo que funciona y no se debe perder

(Auditoría §3.0.) Hoy como bandeja por urgencia con tope; «no comprobado» nunca es «bien» y «en riesgo» en vez de
«perdido»; de cuándo son los datos, visible y con la misma fuente; permisos coherentes entre botón y servidor; deshacer y
reabrir con rastro; enlace a Google Ads prudente; el diagnóstico separa lo que cree, lo descartado y lo no comprobado;
«Ver estos datos» desde el hallazgo; estado en la dirección de la página; vocabulario único vigilado por prueba.

## 6. Capacidades operativas (juicio del 1 dic 2026, sin cuenta real conectada)

| Capacidad | Juicio |
|---|---|
| Detectar rápido | Buena |
| Priorizar | Buena dentro de Hoy; floja entre cuentas |
| Identificar causas | Buena para la caída de leads; básica en el resto |
| Actuar | Buena; sin acciones en lote |
| Comprobar resultados | Existe, repartida en tres sitios |
| Impacto económico | Parcial |
| Muchas cuentas | Buena |
| Ahorro de trabajo | Buena en diseño, sin medir |
