# Qué le falta a Brain (31 dic 2026)

Segunda investigación del [plan](PLAN.md), hecha por Fable 5.2 en solo lectura, sin probar nada. Son propuestas: no están aprobadas ni construidas. Regla: primero probar en webs reales lo que ya existe.

| Orden | Hueco | Qué arregla | Esfuerzo | IA |
|---|---|---|---|---|
| 1 | (construido, [plan](PLAN-FORMULARIOS.md)) Probar los formularios y el correo cada semana | El cliente pierde contactos sin enterarse | Medio | 0 $ |
| 2 | Capturas de antes y después | Hoy Brain comprueba el texto y las piezas, no el aspecto | Medio | 0 $ |
| 3 | Publicaciones y horarios en la ficha de Google | La ficha solo se lee | Medio | 0,02 $ por publicación (estimado) |
| 4 | Botón fijo de llamar o WhatsApp en móvil | El plugin 2.1 ya sabe ponerlo; falta la habilidad | Pequeño | 0 $ |
| 5 | WebP y caché | Velocidad. La caché puede romper formularios: solo recomendar | Grande | 0 $ |
| 6 | Que Google Ads pida la página de campaña | Hoy no la pide nadie | Medio | 0,08 $ por página (estimado) |
| 7 | Recoger datos y fotos reales del cliente | Sin ellos, las páginas de zona y de trabajos se quedan cortas | Medio | 0,09 $ por página (estimado) |
| 8 | Avisar de plugins con fallos de seguridad conocidos | Hoy solo se compara la versión | Pequeño o medio | 0 $ |
| 9 | Ver si faltan las señales de consentimiento de Google | Medición y anuncios en Europa. Arreglarlo es de una persona | Pequeño | 0 $ |
| 10 | Contar en el informe mensual lo que ha hecho Brain | El cliente ve el trabajo | Pequeño | 0 $ |

## Qué simplificar
- **Operaciones del plugin que nadie usa**: `estilo`, `precarga`, `imagen.subir`, `menu.quitar`, `menu.mover`, `seccion.borrar`, `boton_fijo`. Usarlas o apagarlas.
- **Migas**: Google ya no las enseña en móvil. Poco valor en webs pequeñas.
- **Reseñas en la web**: apagada hasta tener de dónde sacarlas y resolver la duda legal.

## Sin verificar
Límites gratuitos de las capturas de Cloudflare, permiso de escritura en la ficha de Google y condiciones de los listados de fallos de seguridad.

- **Fotos con la descripción vacía (2 ene 2027):** 91 de 160 páginas medidas en seis webs, y la auditoría no las cuenta. Plan en [PLAN-FOTOS-SIN-DESCRIBIR.md](PLAN-FOTOS-SIN-DESCRIBIR.md).
