# Tanda C · Ver: captura, velocidad y contraste antes y después

Preparado el 1 ene 2027 por una exploración con Fable 5.2, sin tocar código. Falta pasar el protocolo de decisión antes de construir.

## Recomendación
PageSpeed por página, antes y después, en un trabajo de cola aparte. El motor nunca espera. Hoy la API ya se usa, pero el código tira la captura y no pide accesibilidad (`lib/agentes/integrations.ts`, `pageSpeedLab`).

| Alternativa | Por qué no |
|---|---|
| Solo cifras y la captura pequeña | Una sección a mitad de página no sale: el título en blanco no se vería |
| Calcular el contraste leyendo HTML y CSS | Hay que resolver Elementor y Divi a mano, con muchos avisos falsos y sin captura |

## Diseño
- Tabla `web_run_shots` (migración aditiva): página, fase, cifras, avisos y captura con tope de tamaño. Nada en `web_run_items.payload`: cambiaría la huella que se aprueba.
- «Antes», al quedar preparada la página. «Después», al quedar comprobada. Si «antes» llega tarde, se descarta.
- Máximo tres páginas por trabajo. Borradores y páginas retiradas, fuera.
- Un aviso de contraste nuevo obliga a mirar la página antes de dar el trabajo por bueno. No se deshace solo.
- Disco: 350 KB por captura, 150 MB en total y vaciado a los 30 días.
- Pantalla: «Un texto no se lee», «Carga: 3,1 s → 3,0 s» y un desplegable «Antes y después».

## Riesgos que hay que comprobar primero
- Un blanco sobre blanco exacto puede no dar aviso: la red es la captura, no el aviso.
- Se ve después de publicar. Verlo antes exige el plugin (tanda E).
- Los bloques con animación de entrada pueden salir vacíos en la captura.
- Sin medir: forma real de la respuesta, peso de la captura, cuota con clave y espacio libre del servidor. Primer paso: una llamada real a decoranwo.com y guardarla como caso de prueba.
