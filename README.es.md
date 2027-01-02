# Lambda23 Notia

*Notia, pronunciado NOH-tee-a, del griego nótia, el cálido viento del sur. Un homenaje al lenguaje visual de Notion; sin afiliación con Notion Labs, Inc.*

[简体中文](README.md) · [English](README.en.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · **Español**

> **Una mitad de la pareja.** Este es el plugin de Lambda23 Notia; el [tema compañero](https://community.obsidian.md/themes/lambda23-notia) aporta la barra lateral, las pestañas y Bases con aspecto de página. Cada mitad funciona sola: instala ambas para el Notia completo.
>
> Tema y plugin comparten número de versión; pareja actual: 0.7.1. Actualízalos juntos.

![Notia: una tabla de Bases que se lee como una página de base de datos, con pastillas de status, priority y etiquetas](https://raw.githubusercontent.com/lambda23kimi/lambda23-notia-theme/main/screenshots/main.png)

El plugin complementario del tema [Lambda23 Notia](https://community.obsidian.md/themes/lambda23-notia) ([GitHub](https://github.com/lambda23kimi/lambda23-notia-theme)), útil también por sí solo con otros temas: portadas e iconos, pastillas semánticas, asas de bloque, menú
slash y un marco que se aparta hasta que lo buscas. Lo más nativo,
elegante e invisible posible, y nunca en tu camino.

![Demo](screenshots/demo.gif)

## Destacados

### ✨ Que Jev elija tu emoji

![Sugerencia inteligente sugiriendo candidatos de emoji en el selector de iconos](screenshots/listing/listing-auto-emoji.png)

Elegir un icono es de esas pequeñas decisiones que siempre dejaba para
después, así que ahora elige Jev. Jev es el modelo de decisión rápida de
System One, y el plugin viene ajustado para él por defecto. Abre el icono
de una página, toca **Sugerencia inteligente** y lee la nota (cuánto, lo decides
tú) para ofrecerte una lista corta y ordenada de un conjunto curado de
unos 250 emojis. Tocas uno, pulsas Aplicar y listo. Si vuelven más
candidatos, **Otras opciones** los pagina sin una segunda petición. Otros
modelos también sirven; mira el primer punto de abajo.

- **Desactivada por defecto, con tu propio endpoint**: tú pones la dirección (System One, o cualquier endpoint de chat compatible con OpenAI; un servidor de modelo local también sirve), el nombre del modelo y tu clave API. Lo que cobre tu proveedor por llamada es cosa entre tú y él.
- **Dónde vive la clave**: en Obsidian 1.11.4 o posterior, en el llavero de Obsidian; en versiones anteriores, en el archivo de datos del plugin, y la página de ajustes te lo dice.
- **Formato de la dirección**: un endpoint remoto tiene que ser https; http solo funciona con un servidor local (localhost / 127.0.0.1). Para un endpoint compatible con OpenAI, dame una URL base que termine en `/v1` (yo añado `/chat/completions`) o la dirección completa `…/chat/completions`; si solo pones el host, añado `/v1/chat/completions`, así que un proveedor cuya ruta no siga ninguna de estas dos formas no funcionará.
- **Confirmación antes de enviar**: no se envía nada hasta que tocas el botón, y el primer toque muestra el alcance y la dirección de destino antes de que salga nada; si cambias el alcance o la URL, vuelve a preguntar.
- **Tres alcances**: título y propiedades; eso más el esquema y los primeros 800 caracteres (por defecto); o hasta 8.000 caracteres del cuerpo. Las propiedades que parecen sensibles (claves, tokens, contraseñas) siempre quedan fuera.
- **Útil aunque nunca la actives**: el selector sigue siendo el conjunto completo de emojis del sistema, con categorías, búsqueda (nombres en inglés, más palabras clave en chino para el conjunto común) y botón de aleatorio.

### 🎨 Genera la portada que quieras

![El selector de portada: imágenes de tu bóveda y portadas auto-generadas](screenshots/listing/listing-custom-cover.png)

No quería una carpeta de imágenes de portada que sincronizar y que se
quedara vieja, así que las portadas se pueden generar. El selector tiene
dos lados: **Imágenes de tu bóveda** explora y busca las imágenes que ya
tienes, y **Auto-generar** crea una al momento: sólido, degradado,
mezclas de 2–3 colores y motivos generados, 35 estilos y 12 paletas.
La vista previa es el banner 5:1 tal como quedará en la página, y
puedes arrastrar dentro para mover el dibujo. Dos aleatorios: **Todo
aleatorio** sortea entre todos los tipos y **Mismo tipo** se queda en el
que estás mirando.

Lo que se guarda es una sola línea de frontmatter:
`cover: "notia-cover:style=hills;palette=warm"`. El plugin la
vuelve a renderizar en local como SVG cada vez que se abre la página.
Sin archivo de imagen, sin red, funciona sin conexión; la misma línea
hace siempre la misma portada y se sincroniza como cualquier línea de
texto. Una cosa antes: solo este plugin sabe dibujar esa línea, así que
sin el plugin la portada no se muestra. Tu nota no se toca en ningún caso.

## Funciones

- `cover:` / `icon:` sobre el título, con Add icon / Add cover al
  pasar el cursor. Lee claves de Banners y Pretty Properties. Una
  limitación, dicha claro: la búsqueda de emojis va por
  nombres en inglés (el conjunto común también tiene palabras clave en
  chino); el resto aún no lo he localizado. Explorar por categorías
  y el botón de aleatorio funcionan igual en cualquier idioma.
  El selector de portada explora las imágenes de tu bóveda o
  auto-genera una portada. La portada se reposiciona arrastrando (Guardar/Cancelar) y la posición se guarda como `coverPosition`; el icono de página aparece en el árbol, marcadores, pestañas, listas de Bases, búsqueda y enlaces entrantes.
- Pastillas con color semántico para status/priority; el resto de
  listas usa la misma paleta con hash estable.
- Asas de bloque: arrastra el ⋮⋮ y el bloque entero se mueve contigo;
  una lista anidada lleva su subárbol, las listas numeradas se
  renumeran solas y Esc cancela a mitad de arrastre. Un clic abre el
  menú: mover arriba/abajo, copiar contenido, copiar enlace de
  bloque, duplicar, convertir a texto, títulos, listas de tareas/
  viñetas/numeradas, cita, código, matemáticas, separador o
  cualquiera de los 13 tipos de aviso (callout) de Obsidian, colorear el texto o el fondo, añadir un
  bloque arriba/abajo, seleccionar
  todo el bloque, eliminar. Todo con deshacer normal.
  Arrastrar es solo en escritorio; en móvil el asa sigue al cursor y
  se mueve desde el menú.
- Menú slash con alias en chino, japonés y pinyin (`/biaoti`, `/daiban`), sin interferir con el IME.
- `+` en la barra lateral e iconos en el árbol.
- La cinta y la barra de estado se ocultan y vuelven al tocar el
  borde o al recibir foco; las pestañas quedan visibles por defecto
  y pueden ocultarse desde los ajustes (escritorio). La barra lateral y la cinta flotantes quedan como una tarjeta tranquila pegada al borde de la ventana.

```yaml
---
cover: "notia-cover:style=hills;palette=warm"
icon: 🚀
status: In progress
priority: High
---
```

Todas las funciones activadas por defecto, cero configuración (salvo ocultar las pestañas); apagar un interruptor elimina todo lo que añadió. Sin
telemetría, sin índice del almacén. Tu Markdown sigue plano; solo colorear un bloque escribe una clase span en la nota, quitar el color desde el menú restaura el texto original exacto y sin el plugin se lee como texto normal.

Privacidad: sin telemetría ni cuentas. Por defecto no hay peticiones de
red; las únicas excepciones las controlas tú: cargar una imagen http(s)
que pongas como portada/icono, y Sugerencia inteligente, desactivado por
defecto (qué envía y adónde está todo en la lista de arriba). El botón
**Probar conexión** de los ajustes envía un título de prueba sintético y
tu clave al endpoint que configuraste, sin contenido de notas.

## Instalación

Ajustes → Plugins de la comunidad → busca **Lambda23 Notia**.
Requiere Obsidian 1.9+.

Preguntas e ideas, bienvenidas en [GitHub Discussions](https://github.com/lambda23kimi/lambda23-notia/discussions).
