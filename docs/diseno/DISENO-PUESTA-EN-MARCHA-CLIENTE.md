# Puesta en marcha del cliente: servicios, pasos guiados y progreso (14 dic 2026)

Origen: Enric probó CentrosDym y no encontró el camino. Citas suyas: «no puedo soltar a un junior en esta herramienta» y
«no sé qué tengo que hacer». Aprobó las fases 0-4 sin más preguntas. Rama `feature/puesta-en-marcha-cliente`.

## Lo que se vio en producción (CentrosDym, 14 dic)
1. **No hay un sitio donde ver los servicios.** CentrosDym tiene SEO, Google Ads y mantenimiento web, pero la ficha solo
   tiene la pestaña «SEO». No hay pestaña de Ads. Los servicios contratados están en «Más → Operaciones».
2. **Un único «plan de seguimiento» por cliente.** Sus tres opciones (Mantenimiento web, SEO local, SEO estratégico) suenan
   a servicios, pero son niveles de vigilancia de la web y el SEO; cada uno contiene al anterior.
3. **Un clic activa 10 procesos y no da ninguna señal.** La pantalla dice «Pendiente 11:25» y no queda claro si hay que
   pulsar algo.
4. **El Director aparecía como «Al cerrar cada encargo».** Error ya corregido en la fase 0.

## Inventario: lo que ya existe y se reutiliza
- **Servicios contratados:** `ops_client_services` (catálogo `ops_services`: SEO, Google Ads, Web, Mantenimiento y
  GoHighLevel), cada uno con su responsable. Hoy se editan en «Más → Operaciones».
- **Horas:** `ops_clients.monthly_hours` (total del cliente) y `projects.monthly_hours` (por proyecto; los proyectos llevan
  `service`).
- **Dónde se trabaja cada servicio:**
  - SEO: `projects`.
  - Ads: `ads_accounts.client_id`.
  - Web: activos y conexiones de WordPress (`assets`, `connections`).
  - Vigilancia: `est_client_settings` y `est_process_runs`.
- **Google conectado:** activos de tipo `search_console`, `analytics` y `business_profile` con acceso «sí».

## Tres puntos de vista
- **Quien lo usa (junior o Mayi):** quiere un único sitio que diga qué se le hace al cliente y qué falta para arrancarlo,
  con un botón en cada paso. No le sirven las palabras internas (proceso, plan, señal).
- **Arquitecto:** no duplicar fuentes de verdad, porque ya hay tres «servicios». Que la ficha (app) reúna los datos sin que
  un módulo importe a otro, y sin migraciones si se puede.
- **Producto y costes:** el progreso tiene que ser real, no una barra de adorno. Al arrancar solo se lanzan los procesos
  gratuitos, nunca Opus sin un clic, y ningún paso escribe hacia fuera.

## Alternativas
| | Qué | Coste o riesgo | Decisión |
|---|---|---|---|
| A | No hacer nada y explicarlo en la ayuda | El junior sigue atascado | Descartada |
| B | Tabla nueva `client_services`, con horas y estado por servicio | Cuarta fuente de verdad; migración y sincronización con Operaciones | Descartada |
| C | Varios planes de vigilancia por cliente | Los planes se contienen unos a otros, así que la unión es siempre el mayor; no resuelve Ads | Descartada |
| **D** | **Vista «Servicios» que reúne lo que ya existe** (`ops_client_services`, proyectos, cuentas de Ads, web, vigilancia), más una tarjeta «Puesta en marcha» con pasos derivados de los datos y un arranque con progreso real | Sin migración. Toca solo la ficha y Estrategia | **Elegida** |

## Hipótesis, cuestionada tres veces
**Hipótesis:** D resuelve el atasco sin modelo nuevo.
1. *¿Cumple el objetivo final, que Operaciones sustituya a un humano?* Sí. Los pasos se derivan de los datos, así que
   un agente podrá leerlos mañana («a este cliente le falta X»).
2. *¿Coste oculto?* Las horas por servicio no existen fuera de SEO. Se muestran el total del cliente y las del proyecto
   SEO, sin inventar nada. Si el Director lo necesita, se añadirá una columna aditiva más adelante.
3. *¿Algo que ya tenemos y no usamos?* Sí: «Ejecutar ahora» por proceso y `runProcess`. El arranque los reutiliza en
   secuencia.

## Qué se construye
**F0 (hecho).**
- Etiqueta «A petición» del Director y «Ante algo grave» del análisis por alerta.
- La revisión trimestral, retirada, deja de mostrarse.

**F1. Pestaña «Servicios» de la ficha**, en lugar de «SEO»; `?tab=seo` sigue llevando a ella. Una tarjeta por cada
servicio contratado, con:
- su responsable;
- dónde se trabaja, con enlaces: proyectos SEO, cuentas de Ads vinculadas (o «Vincular en Google Ads») y webs y
  conexiones;
- el estado de la vigilancia automática.

Además, el botón «Añadir o quitar servicios» lleva al formulario de Operaciones. Los proyectos SEO siguen en la pestaña.

**F2. Tarjeta «Puesta en marcha»**, arriba del Resumen, mientras quede algún paso por hacer. Lleva una barra «n de 7» y un
botón por paso:
1. servicios contratados;
2. responsable de cada servicio;
3. horas al mes;
4. Google conectado: Search Console si hay web o SEO, y la cuenta de Ads si hay Ads;
5. vigilancia automática en marcha;
6. al menos un objetivo;
7. estrategia del trimestre aprobada (Director).

**F2b. Arranque con progreso.**
- Al activar la vigilancia, o al pulsar «Comprobar todo ahora», se lanzan **solo los procesos gratuitos**, uno detrás de
  otro, en segundo plano.
- La pantalla muestra la lista en vivo (hecho ✓, en marcha, en cola, con error) y se refresca sola cada 4 s.
- El estado del arranque vive en memoria del proceso web. Tras un reinicio, lo que no llegó a correr lo hará el
  planificador a su hora, y la lista lo dice.
- La pantalla sin plan recomienda un nivel según los servicios y explica qué pasará al activarlo.

**F3. Para un junior.**
- Nombres: «Seguimiento automático» (no «Plan»), «Servicios» y una sola «Estrategia».
- La ficha queda en este orden: Resumen · Servicios · Encargos · Rendimiento · Estrategia · Preguntas.
- Al final, un recorrido en Chrome con guion («pon en marcha un cliente», «¿qué le hacemos a este cliente?»), arreglando
  lo que se vea.

## No verificado
- El tiempo real del arranque, que depende de Google.
- Si Search Console limita la cuota al lanzar varios procesos seguidos; por eso van en secuencia.
