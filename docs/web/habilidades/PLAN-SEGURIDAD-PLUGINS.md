# Plan · plugins con fallos de seguridad o abandonados

2 ene 2027. Encargo BRAIN-MARCA. **Auditado por Fable y construido el 2 ene 2027 sin el punto 6 ni `web.plugin_retirado`** ([auditoría](AUDITORIA-PLANES-2-ENE.md)). Código en `lib/web/diagnostico/seguridad.ts`. Medido con la fuente real: avisa de Elementor 4.4.3, LiteSpeed 7.9.5, MainWP Child 6.5.1 y WP Rocket 3.18.1.5.

## Qué pasa
Brain avisa de «Plugins sin actualizar» y los actualiza. No distingue una versión nueva sin más de un agujero conocido, no dice nada de los plugins retirados de WordPress.org y no cuenta los desactivados, cuyo código sigue en el servidor.

## Medido el 2 ene 2027
Con los plugins reales de las dos webs de prueba y tres versiones viejas de control, desde fuera y sin tocar nada:

| Web | Plugins mirados | Con fallo conocido en su versión |
|---|---|---|
| decoranwo.com | 16 | 1: Elementor 4.4.3 (se arregla en 4.4.4) |
| muynoni.com | 16 | 3: LiteSpeed Cache 7.9.5, MainWP Child 6.5.1 y WP Rocket 3.18.1.5, este desactivado |
| Control | 3 | 3, uno de ellos cerrado desde 2024 |

Los demás no dieron aviso. Solo he comparado las versiones con los rangos publicados: no he comprobado los fallos uno a uno.

## Fuentes
- **WPVulnerability** (`www.wpvulnerability.net/plugin/<nombre>/`): sin clave y con licencia CC0, uso comercial incluido. Pide un uso razonable y no publica un límite. Da el rango de versiones y la gravedad.
- **WordPress.org** (`plugins/info/1.2`): dice si está cerrado, por qué y cuándo se actualizó.
- Solo se manda el nombre público del plugin. Nunca la web, el cliente ni la versión.

## Tres puntos de vista
- **Seguridad:** importa más la gravedad y si hace falta tener cuenta que el número de fallos. Un plugin cerrado no recibe más arreglos.
- **Quien mantiene la web:** quiere saber cuál va primero y que lo haga Brain. Otra lista larga no ayuda.
- **Coste y dependencia:** 0 $. Si la fuente se cae, el aviso de siempre tiene que seguir igual.

## Alternativas
| Opción | A favor | En contra |
|---|---|---|
| A. Nada | Coste cero | Un agujero grave parece una actualización más |
| B. Un servicio de pago | Datos revisados | Contratar es decisión de Enric, y lo gratuito ya encuentra los casos |
| C. Fiarse de Wordfence, que ya llevan las dos webs | Ya está instalado | Avisa dentro de cada web, no en Brain. No todos los clientes lo tienen |
| **D. Cruzar la lista de plugins con las dos fuentes** | Sin plugin nuevo, sin IA, reutiliza el arreglo que ya existe | Depende de una fuente que puede fallar |

**Decisión propuesta: D.**

## Cómo sería
1. Función pura `fallosDe(version, rangos)` con pruebas. Si un rango no se entiende, no se avisa.
2. Consulta por nombre de plugin, guardada 24 horas y común a todas las webs. Pocas a la vez y con espera máxima.
3. Dos avisos nuevos:
   - **`web.plugin_con_fallo`**: «importante» si se puede atacar sin cuenta o la gravedad es alta; si no, «aviso». Cuenta también los desactivados.
   - **`web.plugin_retirado`**: cerrado en WordPress.org. Si el autor lo cerró por decisión propia se dice así, sin alarmar.
4. Con versión nueva disponible, lo hace Brain con «Actualizar plugins», que ya existe, y va antes que el resto. Un plugin no sale en dos tareas.
   **Prioridad:** hoy «Actualizar WordPress y sus plugins» de muynoni.com salía con prioridad baja y para marzo, con dos fallos conocidos dentro. Con fallo conocido tiene que entrar este mes.
5. Sin versión nueva (licencia caducada, retirado), lo decide una persona: renovar, cambiar o borrar. **Brain nunca borra ni desactiva un plugin.**
6. **El maquetador, con cuidado, también lo hace Brain.** Hoy Elementor, Divi y parecidos van siempre a mano, y el único fallo de decoranwo.com es de Elementor. Propuesta: solo si tiene un fallo conocido y es un parche (4.4.3 → 4.4.6), con copia previa, captura antes y después de cinco páginas de tipos distintos y vuelta atrás. Tienda, pagos, reservas e idiomas siguen a mano.
7. **`web.php_antiguo`**, con el mismo criterio: la web ya dice su PHP y hoy nadie lo mira. muynoni.com va con el 8.0, sin arreglos de seguridad desde noviembre de 2023, y en decoranwo.com PublishPress no se actualiza porque pide otro más nuevo. Las fechas van en una tabla en el código. Cambiarlo es del alojamiento: lo hace una persona.
8. Si la fuente no contesta, el aviso queda «sin comprobar»: ni se crea ni se da por resuelto.

## La decisión, puesta a prueba
- **¿Sirve al objetivo final?** Sí: mantenimiento con prioridad real, y Jesús solo revisa.
- **¿Qué coste oculto tiene?** Un aviso falso gasta confianza. Por eso la versión exacta y la fuente se enseñan en el detalle.
- **¿Hay algo que ya tenemos?** La lista de plugins, el aviso de antiguos y la habilidad que actualiza y vuelve atrás.

## Cuándo se da por bueno
- En las dos webs de prueba salen esos cuatro y ninguno más, salvo que cambien las versiones.
- Tras actualizar Elementor y LiteSpeed con Brain, el aviso se cierra solo.
- Con la fuente caída no aparece ni desaparece nada.

## Sin verificar
- Mirado en Elementor 4.4.6: su último cambio de datos en `core/upgrade/upgrades.php` es de la 3.26. Un parche dentro de la 4.4 solo apunta la versión nueva. Falta hacer la ida y la vuelta de verdad, y mirar Elementor Pro y Divi.
- El significado oficial de `unfixed` y `closed`: su documentación no se pudo leer.
- Cuánto tarda la fuente en recoger un fallo nuevo y si limita las peticiones.
- Un plugin de pago con el mismo nombre que otro gratuito: puede recibir avisos ajenos.
