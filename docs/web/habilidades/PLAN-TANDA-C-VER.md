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

## Decisión (1 ene 2027): seguir, con cambios
Auditoría independiente con Fable 5.2 sobre el código. Tal como estaba, no servía: en los trabajos sin visto bueno previo el «antes» llegaba siempre tarde, y el aviso no impedía dar el trabajo por bueno.

Tres miradas: quien valida (Jesús), SEO técnico, y arquitectura y costes. Alternativas descartadas: solo cifras (no se ve una sección a mitad de página); contraste leyendo CSS (muchos avisos falsos); que la persona abra cada página (es lo que hay hoy); navegador propio en el servidor (necesita permiso de Enric para Docker; no bloquea esto); vista previa de cambios sobre una página publicada (frágil en Divi y Elementor).

Cambios obligatorios:
1. Lo que cambia el aspecto espera a tener su «antes», con caducidad de unos 2 minutos.
2. No se puede dar por bueno mientras falte una captura no caducada, y los avisos hay que mirarlos. Se calcula al leer, sin tocar lo aprobado. La pantalla se refresca mientras falten.
3. La primera página espera su «después». Si hay un aviso nuevo, el trabajo se para y avisa.
4. «No se ha podido ver» es un estado propio, nunca «sin avisos».
5. Un aviso es nuevo por su texto y sus colores, no por su sitio en la página.
6. Velocidad: avisan el peso, los saltos y las imágenes sin tamaño. Los segundos solo informan.
7. Método nuevo `ver()` en `SpeedSource`; un límite de Google no marca como rota la integración de SEO.
8. El mismo parámetro contra la caché antes y después.
9. Páginas: las tres primeras del trabajo, no la muestra. La muestra se elige al acabar, y el «antes» hay que pedirlo al empezar. Si cambia toda la web, la portada. Queda pendiente una por plantilla.
10. Imagen por ruta propia, con cuenta y permiso. Fuera de las copias diarias. Se borra 7 días después de cerrar; quedan las cifras.
11. Si otro cambio o un deshacer toca la página antes de la captura, se descarta.

Después, en la tanda E: enlace temporal firmado para ver los borradores antes de publicarlos.

Sin verificar: forma y peso reales de la respuesta, cuota de la clave, si detecta el caso real y si Google abre las dos webs de prueba.

## Primera prueba real (1 ene 2027, decoranwo.com)
Trabajo `b9ace67a`, sección nueva en `/almacenamiento-minimalista/`. Antes y después listos en menos de un minuto tras publicar, a 412 px de ancho y unos 15.000 de alto. Sin avisos de lectura: la sección se lee bien.

- **Corregido:** las capturas se abren donde empieza el cambio (`primeraFilaDistinta`, sin IA, 76 ms). Antes había que bajar decenas de pantallas.
- **Lo que Brain no ve todavía:** en móvil el título de la página sale cortado por la derecha, antes y después. Google no avisa de ello. Falta detectar texto que se sale o se corta y abrir el trabajo que lo arregla (tamaño de letra en móvil). Pasa antes por el protocolo de decisión.
- **Sin probar:** el caso de contraste malo en real y la parada tras la primera página.
