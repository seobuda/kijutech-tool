# Plan · formularios que enseñan su código

2 ene 2027. Encargo BRAIN-MARCA. **Sin construir: falta la auditoría independiente (Fable). Necesita una operación nueva en el plugin.**

## Qué pasa
En centrosdym.com, 7 de 48 páginas de la muestra enseñan `[gravityform id=»2″ …]` donde debía haber un formulario. Brain ya lo detecta en toda la web, también en ventanas emergentes. No lo arregla.

## Causa, comprobada en parte
- Las comillas torcidas **no** son la causa: las pone WordPress al pintar un código que no ha ejecutado. Comprobado en la web local.
- El plugin **no** está apagado: las mismas páginas pintan otros cinco formularios.
- Queda que el código esté en un módulo que no ejecuta códigos, o que lo pinte otro plugin. **Sin verificar:** en una web de cliente solo se mira desde fuera.

## Tres puntos de vista
- **Conversión:** es un contacto perdido cada vez que alguien pulsa ese botón. De lo más rentable que se puede arreglar.
- **WordPress:** el arreglo bueno es mover el código a un módulo de formulario. Cambiarlo dentro del mismo módulo no sirve.
- **Seguridad:** el plugin prohíbe escribir códigos, con razón: uno cualquiera puede ejecutar cosas. Solo puede mover uno que ya estaba en la página.

## Alternativas
| Opción | A favor | En contra |
|---|---|---|
| A. Solo avisar, como ahora | Sin riesgo | Lo hace Jesús a mano |
| B. Mover el código que ya está a un módulo de códigos, en el mismo sitio | Lo hace Brain y se deshace | Operación nueva; distinta en Elementor, Divi y bloques |
| C. Cambiar el botón para que lleve a la página de contacto | Ya se puede, con `botones` | No arregla el formulario |

**Propuesta: B, solo para Elementor y Divi, y solo con un formulario que exista y esté activo.** Si no se puede, C.

## Cuándo se da por bueno
En decoranwo.com y muynoni.com se pone a propósito un código donde no se ejecuta. Brain lo cambia, el formulario se ve y deshacer deja la página idéntica.
