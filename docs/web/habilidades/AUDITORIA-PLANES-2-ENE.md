# Auditoría de los cinco planes pendientes

2 ene 2027. Fable 5.2, solo lectura del código, sobre `feature/marca-bb-siguiente`. Construye Opus 5.6.

| Plan | Veredicto | Qué se hace |
|---|---|---|
| [Seguridad de plugins](PLAN-SEGURIDAD-PLUGINS.md) | Construir con cambios | **Construido** sin el punto 6 ni `web.plugin_retirado` |
| [Imágenes rotas](PLAN-IMAGENES-ROTAS.md) y [sin describir](PLAN-FOTOS-SIN-DESCRIBIR.md) | Construir con cambios | Primero solo avisos, con un único dato del rastreo para las dos cosas |
| [Cabecera de categorías](PLAN-CABECERA-CATEGORIAS.md) | Construir con cambios | Solo categorías de entradas, una vez y en la consulta principal |
| [Rendimiento](PLAN-RENDIMIENTO.md) | Replantear D; C tras medir | El mapa de Rank Math se vacía aparte, ya |
| [Formulario a la vista](PLAN-FORMULARIO-A-LA-VISTA.md) | No construir aún | El aviso dice qué código se ve. Falta saber en qué pieza está |

## Lo que cambia en los planes
- **Elementor no se puede llevar a una versión concreta:** WordPress instala la última. Si ya es otra rama, vuelve a una persona. Sigue a mano.
- **La vuelta atrás de un plugin repone archivos, no la base de datos.** Por eso los maquetadores siguen fuera.
- **Un aviso por plugin**, no una lista: si la fuente falla en dos, esos dos ni se abren ni se cierran.
- **Fotos de Google Docs (14 de 15 rotas):** el 403 puede ser contra nuestro servidor y no contra las visitas. No se quita ninguna hasta verlo desde un navegador.
- **Las direcciones de imágenes necesitan su propio cupo**, aparte de los enlaces salientes.
- **PNG con paleta:** el criterio de calidad y el ahorro prometido no se cumplen a la vez en la prueba local.

## Orden
1. Seguridad de plugins. 2. Mapa de Rank Math. 3. Avisos de imágenes. 4. Cabecera de categorías. 5. Quitar `<img>` rotas del texto. 6. PNG, si las medidas lo sostienen. 7. Elementor automático y formulario.
