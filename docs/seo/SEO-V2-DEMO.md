# SEO v2: cuenta DEMO

Una cuenta aparte (`demo-seo-v2`) con cuatro clientes inventados y dominios `.example`. Sirve para ver y probar el
departamento sin saldo en DataForSEO y sin tocar a ningún cliente.

| Cliente | Para ver | Estrategia |
|---|---|---|
| Clínica Dental Arrayán | un problema grave, dos páginas que se pisan, enlaces y artículos por revisar | una propuesta por decidir con dos apuestas; reseñas en marcha (de 31 a 52) |
| Reformas Tramontana | un cliente que sube, con un ensayo en marcha | activa, semana 7: una apuesta con buena señal y otra sin señales; un cambio por decidir, una duda sin responder y algo que debe el cliente |
| Academia Faro Norte | un plan de servicio por aprobar | cuatro terminadas: tres leídas a los seis meses, con un ejemplo de cada veredicto, y una cerrada |
| Fisioterapia Olmo Alto | un cliente sin datos (estados vacíos) | ninguna |

La propuesta, el cambio, los avisos, los cierres y la lectura los calculan las funciones de verdad. A mano solo se escribe lo
que ya habría pasado: trabajos hechos, sus fechas y su medición.

## Cómo se evita que gaste o se mezcle

- Contesta el simulador solo si la cuenta es `demo-seo-v2` **y** el servidor tiene `SEO_DEMO=1`. Producción no la tiene.
- Una cuenta real nunca recibe datos simulados, aunque la variable esté puesta.
- La cuenta DEMO nunca llega a la fuente de pago, aunque falte la variable: se bloquea.
- Los borradores de WordPress y las imágenes de la DEMO también son simulados y lo dicen en pantalla.

## Ver, sembrar y borrar

Se ejecuta dentro del contenedor que tenga el código, nunca en Windows. Sin `SEO_DEMO_ACCION` solo enseña lo que hay.

```
SEO_DEMO=1 SEO_DEMO_ACCION=ver     ./node_modules/.bin/vitest run --config scripts/seo-demo.config.ts
SEO_DEMO=1 SEO_DEMO_ACCION=sembrar ./node_modules/.bin/vitest run --config scripts/seo-demo.config.ts
SEO_DEMO=1 SEO_DEMO_ACCION=borrar SEO_DEMO_CONFIRMO=demo-seo-v2 ./node_modules/.bin/vitest run --config scripts/seo-demo.config.ts
```

- `sembrar` deja a los tres usuarios sin poder entrar, salvo que `SEO_DEMO_HASH` lleve el bcrypt de una contraseña.
- `borrar` elimina la cuenta DEMO y todo lo que depende de ella. No toca ninguna otra. No se puede deshacer; se vuelve a sembrar.

## Ver los fallos

Con una búsqueda que contenga `demo:saldo`, `demo:error` o `demo:vacio`, el simulador falla a propósito. Con
`SEO_DEMO_FALLO=saldo` (o `error`, `vacio`) falla siempre.

## Cuando haya saldo en DataForSEO

No hay nada que cambiar en el código. Cada cuenta real usa ya la fuente de pago que tenga conectada, con el tope mensual por
proyecto de siempre.
