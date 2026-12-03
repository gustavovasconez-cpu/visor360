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

En el visor: arrastra, o usa las flechas del teclado. Hay un botón de pantalla completa. Gira solo, despacio, hasta el primer toque. Para dejarlo quieto desde el inicio, agrega `&auto=0`.

## 2. Grabar

La guía está en la pestaña **Guía de grabación** (`subir/#guia`). `guia-grabacion.html` sigue abriendo esa pestaña. Resumen:

1. Teléfono horizontal.
2. Camina despacio un círculo completo y sigue un paso más al cerrar.
3. Misma distancia, unos 2–3 metros. No te acerques al final.

## 3. Subir desde el celular

`subir/` es la aplicación del concesionario, en tres pestañas (abajo en el teléfono, arriba en el computador). Se puede instalar (manifiesto + service worker). En **Grabar** se ve cómo dar la vuelta, se escribe la placa y se aprieta **Grabar video** (cámara) o **Elegir un video**.

La subida pasa por una sola función, `uploadVideo(file, meta)`, en `subir/config.js`.

- `UPLOAD_URL` vacío: modo demostración. No se envía el archivo. La barra avanza y al final se muestra el ejemplo Fortuner, con el código listo para copiar.
- Cuando exista el Worker de Cloudflare, pega su dirección en `UPLOAD_URL`. El archivo explica el JSON que el Worker tiene que responder (`uploadUrl` firmada de R2).

En el mismo formulario, **Precio** y **Subasta** son opcionales. El precio puede ser un número (`28500`) o un texto (`A consultar`). La subasta se elige de la lista (`subastas/index.json`) o se escribe un código nuevo (`abril-2026`). Esos datos viajan en `uploadVideo(file, meta)` como `precio`, `subasta` y `placa`. En modo demostración no se guarda un JSON: el resultado solo los muestra. El archivo de la galería se crea a mano, como se explica más abajo.

**Copiar código** copia el iframe con la dirección absoluta de GitHub Pages. **Enviar por WhatsApp** abre un mensaje con el enlace del visor. **Copiar enlace** copia solo esa dirección. **Código QR** muestra el mismo enlace para escanear y se puede descargar en PNG. El QR se dibuja en el teléfono; no usa un servicio externo. Si escribiste una subasta, debajo aparecen los mismos cuatro botones para la galería entera (un iframe, el enlace, WhatsApp y el QR). La pestaña **Así lo ve el cliente** muestra el ejemplo Fortuner y los botones de un solo carro.

## 4. Preparar los cuadros

Hace falta numpy (`pip install numpy` si falta) y FFmpeg.

```bash
python3 process.py video.mp4 cars/fortuner --frames 36 --width 720 --mobile-width 640 --quality 80 --mask-plates
```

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

El resultado queda en `cars/<id>/`: `manifest.json` y `frames/<ancho>/000.webp` …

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
- La ficha de cada carro usa el primer cuadro (`frames/640/000.webp`) y lo carga cuando hace falta (`loading="lazy"`). Tocar una ficha abre el visor de ese carro. Solo hay un visor a la vez; Volver (o atrás del teléfono) lo cierra y suelta las fotos.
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
