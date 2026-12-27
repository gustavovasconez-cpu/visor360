# Visor 360

El comprador gira el carro con el dedo. Tú grabas una vuelta, preparas los cuadros y pegas un iframe en la ficha.

Todo es HTML, CSS y JavaScript sin herramientas de build. El único programa extra es Python 3, con FFmpeg y numpy.

## 1. Ver el demo

En esta carpeta:

```bash
python3 -m http.server 8765
```

- Inicio: http://127.0.0.1:8765/
- App (pestañas Grabar, Así lo ve el cliente, Guía): http://127.0.0.1:8765/subir/
- Así lo ve el cliente: http://127.0.0.1:8765/subir/#cliente
- Guía para grabar: http://127.0.0.1:8765/subir/#guia
- La dirección vieja http://127.0.0.1:8765/guia-grabacion.html abre esa misma guía
- Visor: http://127.0.0.1:8765/viewer/?car=fortuner&client=demo
- Cliente apagado: http://127.0.0.1:8765/viewer/?car=fortuner&client=inactivo
- Galería de la subasta de ejemplo: http://127.0.0.1:8765/galeria/?subasta=demo-subasta
- Subasta ya cerrada: http://127.0.0.1:8765/galeria/?subasta=demo-cerrada
- Subasta de un cliente apagado: http://127.0.0.1:8765/galeria/?subasta=demo-inactiva

En el visor: arrastra en horizontal, o usa las flechas del teclado. Abajo están Exterior, Techo e Interior, solo si ese carro tiene cuadros de esa vista. **Ver interior** entra a la cabina; **Exterior** (o Escape) vuelve al mismo ángulo de afuera. Gira solo, despacio, hasta el primer toque. Para dejarlo quieto desde el inicio, agrega `&auto=0`.

## 2. Grabar

La guía está en la pestaña **Antes** (`subir/#antes`). La dirección vieja `subir/#guia` y `guia-grabacion.html` abren esa misma pestaña. Resumen:

1. Teléfono horizontal.
2. Camina despacio un círculo completo y sigue un paso más al cerrar.
3. Misma distancia, unos 2–3 metros. No te acerques al final.

Puedes grabar hasta tres videos del mismo carro. Los tres empiezan de frente y giran para el mismo lado. No es una sola caminata de afuera hacia adentro.

- **Exterior.** A la altura de la ventana, a 2–3 metros.
- **Techo.** Desde un palo de 2,5–3 metros, con el teléfono unos 30° hacia abajo (se ven el techo y el capó).
- **Interior.** Desde el centro del carro, en horizontal, empezando de cara al tablero.

## 3. Subir desde el celular

`subir/` es la aplicación del concesionario, en cuatro pestañas: **Antes**, **Grabar**, **Cliente** y **Compartir** (abajo en el teléfono, arriba en el computador). Se puede instalar (manifiesto + service worker). En **Grabar** se ve cómo dar la vuelta, se escribe la placa y se aprieta **Grabar video** (cámara) o **Elegir un video**.

La subida pasa por una sola función, `uploadVideo(file, meta)`, en `subir/config.js`.

- `UPLOAD_URL` vacío: el teléfono prepara la vista con el video que grabaste. No se envía el archivo. La vista queda solo en ese aparato: no hay enlace, QR ni código para compartirla. Si el video no se puede leer, la página lo dice y no muestra el carro de ejemplo en su lugar.
- El exterior es obligatorio. Techo e interior son opcionales: si no hay video, esa vista no aparece.
- Cuando no has preparado un video, la pestaña Cliente sigue mostrando el ejemplo Fortuner.
- Cuando exista el Worker de Cloudflare, pega su dirección en `UPLOAD_URL`. El archivo explica el JSON que el Worker tiene que responder (`uploadUrl` firmada de R2).

En el mismo formulario, **Precio** y **Subasta** son opcionales. El precio es un número: se escribe `28500` y se ve `$ 28.500`. Al subir se guarda el número limpio, sin puntos. La subasta se elige de la lista (`subastas/index.json`) por su nombre, o se escribe un nombre nuevo. Esos datos viajan en `uploadVideo(file, meta)` como `precio`, `subasta` y `placa`. Si `UPLOAD_URL` está vacío, Compartir explica que la vista es solo de este teléfono y no ofrece un enlace del ejemplo como si fuera el carro nuevo. El archivo de la galería se crea a mano, como se explica más abajo.

En **Compartir**, el orden es **Enviar por WhatsApp**, **Copiar enlace** y **Código QR**. El iframe para pegar en la ficha está cerrado bajo **Para la página web del cliente**. El QR se dibuja en el teléfono; no usa un servicio externo. Si escribiste una subasta, debajo aparecen los mismos botones para la galería entera, con el nombre de la subasta (no el código del archivo). La pestaña **Cliente** muestra el ejemplo Fortuner y no descarga los cuadros hasta que se abre.

## 4. Preparar los cuadros

Hace falta numpy (`pip install numpy` si falta) y FFmpeg.

Un solo video (el exterior), como antes:

```bash
python3 process.py video.mp4 cars/fortuner --frames 36 --width 720 --mobile-width 640 --quality 70 --mask-plates
```

Hasta tres videos del mismo carro. El que no pases, no se genera, y el visor esconde ese botón:

```bash
python3 process.py cars/mi-carro --exterior vuelta.mp4 --techo techo.mp4 --interior cabina.mp4 --mask-plates
```

Si todavía no tienes el video del techo ni el del interior, este comando arma cuadros de muestra marcados **EJEMPLO** a partir del exterior que ya está en la carpeta:

```bash
python3 process.py cars/fortuner --placeholders
```

El celular usa cuadros de hasta 960 px de ancho, calidad 70. Si el video es más chico, no se agranda. La primera pasada son 12 cuadros (uno de cada tres) y conviene que pesen menos de 600 KB: el script lo avisa y, si hace falta, vuelve a comprimir solo el tamaño de celular.

Qué hace el script, en orden:

1. **Cierre de la vuelta.** Compara un cuadro del inicio (cerca de 0,8 s) con el resto. Busca el más parecido después de la mitad del video y después del lado opuesto del carro. Ese tiempo es el final, y no se incluye: si se incluye, el loop se traba en un frente repetido.
2. **Muestreo por ángulo, no por tiempo.** Con la correlación de fase (FFT de numpy) mide cuánto se desplazó la imagen en horizontal entre cuadros seguidos. Esa suma es el avance del giro. Los 36 cuadros salen repartidos en ese avance. En el frente y en la parte de atrás el carro gira pero casi no se desliza de lado, así que el avance tiene un piso y un techo para no saltarse esas caras. Si un tramo se queda quieto, se rellena.
3. **Nitidez.** En cada muestra se queda el vecino con más varianza del laplaciano (el menos borroso).
4. **Estabilizado leve.** Se quita el temblor rápido (el paso al caminar), no el giro. El recorte se mueve unos pocos píxeles dentro de un margen del 3 %.

Si pasas `--start` y `--end`, se usa ese tramo y el resto igual. `--width` no agranda por encima del video. El Fortuner de ejemplo sale de un video vertical de 720×1280, así que escritorio queda en 720 px y el celular en 640 px.

En ese ejemplo el cierre automático quedó en 0,75 s → 26,0 s (el primer cuadro publicado cae en 0,88 s). El parecido entre el primer cuadro y el último es 0,43; el parecido entre el primero y el segundo es 0,65. Antes, con el corte a mano 1,0 s → 22,6 s, el salto del cierre era mucho más grande (el último cuadro ya estaba en otro fondo y más cerca del carro).

La placa no se toca salvo que pases `--mask-plates`. Si al grabar la tapas con la mano o con un papel, deja el flag apagado y el cuadro sale igual que el video.

Con `--mask-plates` el script mira cada cuadro y busca la fila de caracteres grandes. Pinta un rectángulo, del color de la placa, sobre todos menos el primero y el último. El parachoques, la parrilla y las luces no entran en la máscara. En un costado, donde no hay placa, no pinta nada.

El Fortuner publicado se generó con `--mask-plates`. En el frente y atrás se lee la primera letra y el último dígito; el resto de la placa no.

El resultado queda en `cars/<id>/`: `manifest.json`, `poster.webp` y `frames/<ancho>/000.webp` … El techo queda en `techo/` y el interior en `interior/`. En `manifest.json`, `views` dice qué vistas existen. Si una vista no está, el visor no muestra su botón. `ejemplo: true` marca una vista de muestra.

Un carro viejo, solo con `count` y `sizes` en la raíz del manifiesto, sigue abriendo el exterior.

## 5. Galería de una subasta

Una subasta es un JSON en `subastas/<id>.json`. El id va en la dirección: `galeria/?subasta=<id>`.

```json
{
  "client": "demo",
  "title": "Subasta de diciembre",
  "date": "2026-12-06",
  "cierre": "2026-12-20",
  "cars": [
    {
      "car": "fortuner",
      "title": "Toyota Fortuner 2022",
      "placa": "PBX-1234",
      "precio": 32500,
      "note": "Ejemplo"
    }
  ]
}
```

- `client` es la clave de `clients.json`. De ahí salen el nombre, el logo y el color (`accent`, un `#` hex).
- `date` es el día de la subasta, `AAAA-MM-DD`. Se muestra en la cabecera.
- `cierre` es el último día. Pasada esa fecha la galería no enseña los carros: dice “Esta subasta ya terminó”. Sin `cierre`, la galería sigue abierta.
- `cars` es la lista. `car` es la carpeta en `cars/`. `placa` es el texto de la placa. `precio` es un número o un texto, y puede faltar. `note` es una etiqueta corta, opcional.
- Cada ficha lleva una insignia `360°`. Si el carro tiene interior, dice `360° · Interior`. Una ficha de muestra lleva una pastilla `EJEMPLO` en una esquina de la foto.
- Arriba hay un buscador (nombre o código) y, si la subasta sigue abierta, una pastilla `Cierra en N días`.
- La ficha de cada carro usa un cuadro liviano y lo carga cuando hace falta (`loading="lazy"`). Tocar una ficha abre el visor de ese carro, con el nombre, el código y el precio en la barra de abajo cuando existen. Solo hay un visor a la vez; Volver (o atrás del teléfono) lo cierra y suelta las fotos.
- Si la subasta ya cerró, se ve la fecha de cierre y el botón **Ver subastas activas**.
- Si el cliente no existe o está apagado, el mismo texto que el visor: “Vista 360 no disponible”. No se cargan fotos.
- Si el id no existe, “No encontramos esta subasta”.

Agrega una línea a `subastas/index.json`. La galería mira ese índice antes de pedir el archivo: si el id no está, dice que no encontró la subasta y no pide un archivo que no existe. Con la línea, el código también sale en el campo Subasta de la app. `"picker": false` lo deja fuera de esa lista (útil para un ejemplo ya cerrado).

```json
{ "id": "abril-2026", "title": "Subasta de abril", "client": "demo" }
```

`demo-subasta` repite el Fortuner 40 veces, con placas y precios distintos, y cada ficha lleva la etiqueta Ejemplo. Sirve para ver la grilla. `demo-cerrada` ya pasó su cierre. `demo-inactiva` apunta al cliente `inactivo`. Esas dos están en el índice con `"picker": false`.

Una línea para pegar la galería completa en otra página (el iframe de un solo carro no cambia):

```html
<iframe src="https://gustavovasconez-cpu.github.io/visor360/galeria/?subasta=demo-subasta" title="Galería de la subasta" style="width:100%;min-height:70vh;border:0" allowfullscreen></iframe>
```

Cuando la subasta ya no importa, bórrala. No hace falta dejar el JSON:

1. Quita su línea de `subastas/index.json` (la galería deja de pedirla).
2. Borra `subastas/<id>.json`.

Los cuadros en `cars/<id>/` se quedan si ese carro sigue en una ficha suelta. Si no, borra también esa carpeta. Sin la línea del índice, la galería dice que no encontró la subasta.

## 6. Apagar un cliente

En `clients.json`, `"active": false`. El visor y la galería piden ese archivo sin caché. Si el cliente no existe o está apagado, dicen “Vista 360 no disponible” y no cargan las fotos.

Cada cliente puede tener `name`, `logo` (ruta desde la raíz del sitio, por ejemplo `clients/demo.svg`) y `accent` (`#14663f`). La galería los usa. El visor solo mira `active`.

## 7. Publicar en GitHub Pages

Settings → Pages → Deploy from a branch → rama `main`, carpeta `/ (root)`. El archivo `.nojekyll` ya está, para que Pages no ignore las carpetas que empiezan con guion bajo.

Direcciones cuando esté activo:

- https://gustavovasconez-cpu.github.io/visor360/
- https://gustavovasconez-cpu.github.io/visor360/subir/
- https://gustavovasconez-cpu.github.io/visor360/viewer/?car=fortuner&client=demo
- https://gustavovasconez-cpu.github.io/visor360/galeria/?subasta=demo-subasta

Pages puede tardar unos minutos en mostrar un cambio de `clients.json` o de una subasta.

El visor puede avisar una vista más adelante. En `viewer/config.js`, `STATS_URL` está vacío y no se envía nada. Si algún día apunta a una dirección, el visor manda `abrir` al mostrar el carro y `girar` en el primer gesto, con `navigator.sendBeacon` y `{ event, client, car }`. No hay servidor en este proyecto.
