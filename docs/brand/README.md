# OpenCovers — marca

Todo se regenera con `node docs/brand/build.mjs` (Node 22+ y Google Chrome o Chromium; `CHROME=/ruta/a/chrome` si no lo encuentra). Edita ese script, no los archivos generados. El script carga League Spartan y Figtree de Google Fonts y se detiene si no llegan, para que ningún PNG salga con una fuente de reserva.

## La marca
Una **mesa con un sitio libre**, vista desde arriba: el tablero redondo y macizo en el centro, y alrededor seis sillas dibujadas como arcos de extremos redondos. Una de las sillas, la de la una en punto (arriba a la derecha), es el *cubierto libre*: va en ámbar. Un *cubierto* (cover) es un comensal sentado a la mesa; OpenCovers mantiene los cubiertos abiertos a la reserva, y de ahí el nombre.

- **Marca completa** (`mark.svg`): seis sillas. Para 32 px o más.
- **Marca simplificada** (`mark-small.svg`, y dentro de `favicon.svg` y `favicon-*.png`): cuatro sillas más gruesas, la libre arriba a la derecha. Para 16–48 px; por debajo de 32 px, siempre esta.
- **A una tinta** (`mark-black.svg`, `mark-white.svg`): la silla libre no se dibuja. El hueco es el sitio libre, así que la idea no depende del color.
- **En negativo** (`mark-reverse.svg`): mesa y sillas en blanco y la silla libre en ámbar, para fondo berenjena o negro.
- **Icono de app** (`app-icon*.png`): la marca en negativo sobre cuadrado berenjena de esquinas redondeadas. `apple-touch-icon.png` es el mismo icono a sangre, sin esquinas, porque iOS las recorta él mismo.

### Geometría
Lienzo de 120 × 120 con centro en (60, 60); los ángulos se miden en el sentido de las agujas del reloj desde las doce. Todo sale de un módulo de 14:

| | Marca completa | Marca simplificada |
|---|---|---|
| Radio de la mesa | 28 (2 módulos) | 24 |
| Aro libre entre mesa y sillas | 14 (1 módulo) | 16 |
| Sillas (radio interior–exterior) | 42–56 (1 módulo de grosor) | 40–58 |
| Número de sillas | 6, una cada 60° | 4, una cada 90° |
| Silla libre, centrada en | 30° | 45° |
| Separación entre sillas | 13° | 19° |

## Color
| Rol | Valor |
|---|---|
| Berenjena (marca) | `#672654` |
| Ámbar (solo la silla libre) | `#f5a623` |
| Tinta | `#000000` |
| Papel | `#f7f7f5` |
| Campos (solo en piezas de campaña) | `#97aaf6` `#bbf697` `#fed878` `#6ef8fb` |

El berenjena es el color de la marca porque en la app ningún estado de mesa lo usa: el verde es «sentada», el azul «reservada», el ámbar «con retraso» y el rojo «fuera de hora». Así los colores vivos solo significan lo que pasa en la sala. Se usa siempre oscuro: sus tonos claros tiran a rosa, y para fondos suaves se usa el papel.

El ámbar de la silla es el campo `#fed878` oscurecido: el original casi no se ve sobre blanco (contraste 1,4:1) y se confunde con el blanco sobre el berenjena. `#f5a623` da 2,0:1 sobre blanco, 5,2:1 sobre el berenjena y 10,4:1 sobre negro, y es el mismo valor en claro y en oscuro. No se usa para nada más: ni texto, ni botones, ni otra silla.

Marca en berenjena con la silla ámbar sobre papel, blanco o campos claros; en negativo sobre berenjena o negro; a una tinta (negro o blanco) cuando solo hay un color, y en negro sobre el campo ámbar, donde la silla ámbar no se vería. No uses degradados ni sombras.

## Tipografía
Wordmark: **League Spartan 700**, tracking −0,03em. Texto: **Figtree**. Ambas con licencia OFL.

## Logos
- **Horizontal** (`logo-horizontal*`): la «O» mide lo mismo que la mesa (56) y queda a su altura, así que la línea de base es el borde inferior de la mesa. Entre las sillas y el wordmark hay un radio de mesa (28). Con la marca a 120 de alto, el wordmark va a 82.
- **Apilado** (`logo-stacked*`): la marca a 1,5× sobre el wordmark centrado, con la «O» a dos tercios del diámetro de la mesa. Entre las sillas y la «O», módulo y medio.
- Cada uno en cuatro versiones: color, `-reverse` (blanco con la silla ámbar), `-white` y `-black` (una tinta).

## Uso
- Espacio libre: alrededor de la marca, al menos el radio de la mesa (≈ 1/4 del diámetro de la marca).
- Tamaño mínimo: marca completa 32 px; por debajo, la simplificada, hasta 16 px. Logo horizontal, 120 px de ancho.
- La silla libre siempre arriba a la derecha y siempre una sola. No girar, no deformar, no cambiar el berenjena ni el ámbar, no pintar de ámbar otra silla, no poner la marca sobre fotos sin un campo plano debajo.

## Archivos
- `svg/`: `mark`, `mark-reverse`, `mark-black`, `mark-white`, `mark-small`, `app-icon`, `favicon`, `logo-horizontal` y `logo-stacked` (cada uno con `-reverse`, `-white` y `-black`).
- `png/`: marcas en color, en negativo y en blanco (256/512/1024, fondo transparente), iconos de app (180/192/512/1024), `apple-touch-icon` (180, a sangre), favicons (16/32/48 + `favicon.ico`), logos (horizontal en color, `-reverse` y `-white`; apilado en color y `-reverse`), `avatar-400`, `og-image` (1200×630), `github-social-preview` (1280×640), `x-header` (1500×500), `linkedin-banner` (1584×396) y `_contact-sheet` (hoja de revisión).
- Copias que el script escribe fuera de esta carpeta, y que tampoco se editan a mano: `docs/logo.svg` y `docs/logo.png` (README del repositorio), `apps/web/public/favicon.svg`, `apps/web/public/apple-touch-icon.png` y `apps/web/public/email-logo.png` (el logo de los correos).
- La app de sala dibuja la marca en `apps/web/src/components/brand/brand-mark.tsx` con los mismos trazos que `svg/mark.svg` (un test los compara) y toma el ámbar de la variable `--brand-seat` de `apps/web/src/index.css`.

## Pendiente
- Los SVG con wordmark usan texto vivo (League Spartan). Para entregarlos a terceros hay que convertirlo a trazos.
- El nombre "OpenCovers" sigue provisional (ver `docs/cmo-brief.md`, §12).
