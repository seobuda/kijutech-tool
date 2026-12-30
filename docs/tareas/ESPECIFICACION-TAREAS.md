# Tareas en Brain: lista, detalle, checklist e historial

**ID:** TAREAS-BRAIN · **Fijado con Enric:** 29 dic 2026 · **Estado:** en construcción (T1 a T4), autorizada por Enric el 29 dic 2026, con despliegue y prueba.
**Maqueta:** [archivo](maqueta-tareas-v2.html) · [en línea](https://claude.ai/artifact/4KY7AANfULqJgLDU7RiL3X) (privada de Enric). El historial (punto 5) no está en la maqueta.

## Para qué

Jesús se atascaba en «Mi día»: demasiado texto junto y explicaciones difíciles para un junior. El equipo ya conoce ClickUp y
en 2027 trabajará solo en Brain. Se copia la forma de trabajar una tarea, no ClickUp entero. **Solo lo básico.**

Una sola lista y una sola ficha de tarea para todos los departamentos. Se estrenan en SEO.

## Mejoras fijadas

### 1. Lista de tareas
- Sustituye a la tarjeta grande de «Mi día». Espacio = departamento; dentro, una lista.
- Columnas: Tarea, Cliente, Tipo (icono y palabra), Quién (solo en el departamento), Fecha, Prioridad y Avance.
- Grupos por estado: Pendiente, Esperando y Listo. Filtro por cliente; en el departamento, también por persona.
- Tipos: enlaces internos, contenido, error de la web, estructura y diseño.
- Al pulsar cualquier parte de la fila se abre la tarea. El círculo la marca como hecha.
- En el móvil: título, avance y una línea con tipo, cliente y fecha.

### 2. Detalle de la tarea
- Se abre en ventana, al lado o a pantalla completa. Se recuerda la elección.
- Izquierda: propiedades, explicación, checklist y botones siempre visibles: «Ya está hecha», «Necesito ayuda» y «Poner en espera».
- Derecha: comentarios y actividad juntos.

### 3. Explicación para un junior
- Títulos naturales, con el nombre del artículo y no su dirección: «Añadir 3 enlaces internos hacia «Cómo elegir…»».
- Orden: para qué, qué pasa y por qué importa, qué ganamos, cómo se hace, dirección para copiar, checklist, cómo sé que está
  bien y error típico.
- El concepto básico va plegado («¿Qué es un enlace interno?»). «Certeza» lleva una (i) que explica qué se sabe y qué no.
- No se prometen cifras. Los textos salen de plantillas, sin IA. Mandan los presupuestos de `contenido-interfaz`.

### 4. Checklist y porcentaje
- Toda tarea con varias acciones lleva checklist. Cada punto vale lo mismo: 1 de 3 es 33 %.
- Un punto es una acción que se entrega («poner este enlace»). Los pasos de cómo se hace no cuentan.
- El porcentaje sale en la ficha y en la columna Avance. Una tarea de una sola acción muestra «–» hasta que está lista.
- Con puntos sin marcar, «Ya está hecha» avisa de cuántos faltan.
- Cuando Brain comprueba y falta algo, desmarca ese punto, baja el porcentaje y dice cuál es.

### 5. Qué pasa con lo terminado
| Resultado | Dónde queda |
|---|---|
| Recién marcada | Listo · «Comprobando» |
| Está bien | Listo · «Comprobada» |
| Falta algo | Pendiente, arriba, con lo que falta desmarcado |
| No se puede comprobar | Listo · «Sin comprobar» |

- **Mi día:** solo lo terminado hoy, plegado. **Departamento:** los últimos 7 días, plegado.
- **Historial:** todo, por meses, de 50 en 50, con buscador y filtros por cliente, persona y tipo.
- **Ficha del cliente:** su propio historial, con el mismo componente.
- No se borra nada. Un problema que vuelve reabre la misma tarea con sus comentarios. Las que nacen de la estrategia no se
  reabren: cada propuesta nueva es otra tarea (como hoy).
- Las listas cargan **todas las abiertas** y piden las terminadas aparte.

### 6. Cómo responden los botones y la explicación
Fijado el 29 dic tras contrastar ocho guías públicas de UX con Fable 5.2. No se instala ninguna.

| Momento | Qué se ve |
|---|---|
| Pulsado | El botón se apaga y dice «Guardando…». El punto del checklist se marca al instante |
| Tarda (8 s) | «Está tardando más de lo normal» |
| Hecho | Mensaje junto al botón |
| Rechazado | El motivo. El punto vuelve a como estaba y la pantalla se actualiza |
| Sin respuesta | «No sabemos si se guardó» y la pantalla se actualiza |

- **Círculo de la lista:** marca la tarea sin abrirla y ofrece «Deshacer», a mano y sin límite de tiempo mientras se vea el
  aviso. Reutiliza «reabrir». No promete deshacer lo que ya salió: un encargo cerrado en ClickUp sigue cerrado.
- **Tiempo empleado:** en la ficha se pregunta al pulsar «Ya está hecha». Desde el círculo se pregunta después, en el aviso,
  y se puede no contestar.
- **Con puntos sin marcar,** el círculo abre la ficha en vez de terminar la tarea.
- **Explicación:** se pliega a mano y se recuerda por tipo de tarea. Nunca se pliega sola.
  Es una excepción al límite de 60 palabras sobre el pliegue (mide de 94 a 127): quien estrena la ficha es junior y viene a leerla. Se respeta el de 150 por vista. Pendiente de confirmar por Enric; se revisa cuando Jesús la use.
- **Reintentar no duplica:** un comentario enviado dos veces es uno. Lo mismo valdrá para las tareas creadas a mano.
- **A las dos semanas de publicar** se mide por tipo, con una consulta y sin pantalla: ayudas pedidas, vueltas con «falta algo»
  y minutos reales frente a previstos.

## Fuera de la primera versión

- **Más adelante, si hace falta:** tareas que se repiten (10 % de las de ClickUp), adjuntos, menciones con aviso por Telegram,
  tablero, calendario y una frase redactada con IA.
- **No se copia:** subtareas, etiquetas, estimaciones, tareas en varias listas, carpetas, campos y vistas a medida.

Base: 252 tareas de ClickUp creadas en 90 días. Responsable 94 %, descripción 83 %, prioridad 81 %, fecha 66 %, cliente 48 %,
comentarios 19 %, subtareas 2 %, etiquetas y estimaciones 0 %. La ayuda de ClickUp bloquea la lectura automática: se usaron
resúmenes del buscador y no se vieron capturas.

## Lo que ya hay en el código

- `lib/seo/tareas/tareas.ts`, `listTasks`: mezcla abiertas y terminadas con tope de 500 por última modificación. **Fallo a
  corregir:** al pasar de 500, una pendiente antigua puede dejar de verse.
- `projects/[projectId]/tareas/page.tsx`: lo terminado se corta en 60, sin forma de ver el resto.
- `rules.ts`, `shortDay`: tres tareas por cliente y día, salvo urgentes. La maqueta no lo refleja; **se conserva**, con el resto en «Otro día».
- `comprobar-rules.ts`, `comprobarEnlaces`: ya devuelve qué enlaces están puestos, base para marcar puntos.
- `seo_tasks.steps` es una lista de textos: no guarda qué está marcado. `seo_task_events` guarda la actividad y admite notas.
- `lib/operaciones/my-tasks.ts`, `WorkTask`: tipo propio de tarea, separado de ClickUp. Base para la pieza común.

## Orden de construcción

| Fase | Qué entrega | Base de datos |
|---|---|---|
| **T1** | Carga separada de abiertas y terminadas. Lista, detalle y textos nuevos en Mi día y en el departamento | Sin migración |
| **T2** | Historial con buscador, en SEO y en la ficha del cliente | Sin migración prevista; quizá un índice |
| **T3** | Checklist con porcentaje y desmarcado automático | Migración aditiva |
| **T4** | Comentarios en la ficha | Sin migración: `seo_task_events`, con la clave del envío como identificador |
| **T5** | Los demás departamentos | Decisión grande aparte, con el protocolo y el visto bueno de Enric |

Hasta T3 la columna Avance no se enseña: sin puntos guardados, el porcentaje no sería real.

Límites: la lista y la ficha van en componentes comunes, sin importar módulos. Una sola columna izquierda y un solo tema. Los
puntos marcados se guardan con una clave estable (en enlaces, la página de origen), porque Brain recalcula las tareas.

## Criterios de aceptación

1. Con más de 500 terminadas, todas las abiertas siguen saliendo.
2. Pulsar una fila abre su detalle y, al cerrar, se vuelve a la lista en el mismo sitio. Vale con teclado y en móvil.
3. El porcentaje es el mismo en la lista y en la ficha, y sobrevive a que Brain recalcule las tareas.
4. Si falta un enlace, solo se desmarca ese punto. Si la web no responde, no se desmarca nada.
5. Lo terminado ayer no está en Mi día y se encuentra en el historial por cliente, persona, tipo o texto.
6. Un lector no puede marcar, comentar ni reabrir: se comprueba en el servidor.
7. La ficha cumple los presupuestos de texto. Se mira en claro, oscuro, escritorio y móvil.
8. Repetir el envío de un comentario no lo duplica.
9. Pasan `revisor-codigo`, `auditor-ux`, las pruebas y el mapa. Publicar lo autoriza Enric.

## Por resolver al construir

- Crear y editar una tarea a mano: queda para T5. En SEO las tareas nacen de la estrategia, los arreglos y los artículos.
- Tipo «Diseño»: ninguna tarea de SEO nace con él, así que no sale en los filtros. Su color se decide al llevarlo a otro departamento.

## Relacionado, pendiente y no aprobado aquí

- Cerrar las cinco tareas repetidas de RFserveis.
- Textos de enlace propuestos sin tildes.
- Enlaces automáticos en WordPress: aplazado por Enric.
