# Visor 360

El comprador gira el carro con el dedo. Tú grabas una vuelta, preparas los cuadros y pegas un iframe en la ficha.

Todo es HTML, CSS y JavaScript sin herramientas de build. El único programa extra es Python 3, con FFmpeg y numpy.

## 1. Ver el demo

En esta carpeta:

```bash
python3 -m http.server 8765
```

- Inicio: http://127.0.0.1:8765/
- App: http://127.0.0.1:8765/subir/
- Con la marca de ejemplo: http://127.0.0.1:8765/subir/?client=demo
- Pasos: `#a` antes de grabar, `#b` grabar y subir, `#c` así lo ve el cliente, `#d` compartir
- Las direcciones viejas `#grabar`, `#cliente` y `#guia` abren el paso que les toca (B, C y A)
- http://127.0.0.1:8765/guia-grabacion.html abre el paso A
- Visor: http://127.0.0.1:8765/viewer/?car=fortuner&client=demo
- Cliente apagado, en el visor y en la app: http://127.0.0.1:8765/viewer/?car=fortuner&client=inactivo y http://127.0.0.1:8765/subir/?client=inactivo
- Galería de la subasta de ejemplo: http://127.0.0.1:8765/galeria/?subasta=demo-subasta
- Subasta ya cerrada: http://127.0.0.1:8765/galeria/?subasta=demo-cerrada
- Subasta de un cliente apagado: http://127.0.0.1:8765/galeria/?subasta=demo-inactiva

En el visor: arrastra, o usa las flechas del teclado. Hay un botón de pantalla completa. Gira solo, despacio, hasta el primer toque. Para dejarlo quieto desde el inicio, agrega `&auto=0`.

## 2. Grabar

La guía está en el paso **A · Antes de grabar** (`subir/#a`). `guia-grabacion.html` abre ese paso. Resumen:

1. Teléfono horizontal.
2. Camina despacio un círculo completo y sigue un paso más al cerrar.
3. Misma distancia, unos 2–3 metros. No te acerques al final.

## 3. Subir desde el celular

`subir/` es la aplicación del concesionario. Una sola fila de pasos, la misma en el teléfono y en el computador:

- **A · Antes de grabar.** El dibujo de la vuelta y una lista corta.
- **B · Grabar y subir.** La placa, grabar o elegir el video, y la barra de progreso.
- **C · Así lo ve el cliente.** El visor, como en el teléfono del comprador.
- **D · Compartir.** Copiar código, WhatsApp, copiar enlace y QR.

Al final de A, B y C hay un botón **Siguiente**. Se puede instalar (manifiesto + service worker).

La subida pasa por una sola función, `uploadVideo(file, meta)`, en `subir/config.js`.

- `UPLOAD_URL` vacío: modo demostración. No se envía el archivo. La barra avanza y el paso C muestra el ejemplo Fortuner. El código del paso D abre ese ejemplo.
- Cuando exista el Worker de Cloudflare, pega su dirección en `UPLOAD_URL`. El archivo explica el JSON que el Worker tiene que responder (`uploadUrl` firmada de R2).

En el paso B el teléfono prepara la vista 360 aquí mismo: el exterior es obligatorio, el techo y el interior son opcionales. El video no se envía. La vista queda solo en ese teléfono, y el paso D no ofrece un enlace que abra el carro de ejemplo como si fuera el nuevo. Si no se eligió un video, el paso C sigue mostrando el Fortuner de ejemplo.

En el paso B, **Precio** y **Subasta** son opcionales. Esos datos viajan en `uploadVideo(file, meta)` como `precio`, `subasta` y `placa`. Si escribiste una subasta, el paso D también da el código, el enlace, WhatsApp y el QR de la galería.

El enlace y el iframe incluyen `client`. Sin `?client=` en la app, usan el cliente `demo`. Con `?client=taller`, usan `taller`.

**Copiar código** copia el iframe con la dirección absoluta de GitHub Pages. **Enviar por WhatsApp** abre un mensaje con el enlace del visor. **Copiar enlace** copia solo esa dirección. **Código QR** muestra el mismo enlace para escanear y se puede descargar en PNG. El QR se dibuja en el teléfono; no usa un servicio externo.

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

## 5. Clientes

`clients.json` en la raíz es la lista única. La app (`subir/?client=ID`) y el visor (`viewer/?car=…&client=ID`) leen ese archivo, sin caché.

Cada cliente puede llevar nombre, logo y color:

```json
"taller-norte": {
  "active": true,
  "name": "Taller Norte",
  "logo": "assets/clientes/taller-norte.svg",
  "accent": "#0b6e4f"
}
```

Para agregar uno:

1. Pon el logo en `assets/clientes/<id>.svg` o `.png`. Tiene que ser un archivo tuyo, no el logo de otra marca.
2. Agrega la entrada en `clients.json`, junto a `"active"`.
3. Abre `subir/?client=<id>`.

`accent` es un color hex, como `#0b6e4f`. Pinta los botones y los pasos. El encabezado muestra el logo, el nombre y un crédito chico «con Visor 360». El visor muestra el logo en una esquina. `demo` es el ejemplo: el dibujo está en `assets/clientes/demo.svg`.

Si no hay `?client=`, o ese id no está en el archivo, la app muestra la marca Visor 360. El enlace que se copia igual lleva `client` (el de `DEFAULT_CLIENT` en `subir/config.js`, hoy `demo`).

`"active": false` apaga ese cliente. El visor y la app dicen «Vista 360 no disponible» y no cargan las fotos. `inactivo` es el ejemplo. Si el cliente no existe, el visor también dice que no está disponible.


## 6. Galería de una subasta

Una subasta es un JSON en `subastas/<id>.json`. El id va en la dirección: `galeria/?subasta=<id>`.

```json
{
  "client": "demo",
  "title": "Subasta de diciembre",
  "date": "2026-12-06",
  "cierre": "2027-12-31",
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

- `client` es la clave de `clients.json`. De ahí salen el nombre, el logo y el color.
- `cierre` es el último día. Pasada esa fecha la galería dice “Esta subasta ya terminó”.
- Si el cliente no existe o está apagado: “Vista 360 no disponible”.
- Si el id no existe: “No encontramos esta subasta”.

`demo-subasta` repite el Fortuner para ver la grilla. `demo-cerrada` y `demo-inactiva` están en el índice con `"picker": false`.

```html
<iframe src="https://gustavovasconez-cpu.github.io/visor360/galeria/?subasta=demo-subasta" title="Galería de la subasta" style="width:100%;min-height:70vh;border:0" allowfullscreen></iframe>
```

## 7. Publicar en GitHub Pages

Settings → Pages → Deploy from a branch → rama `main`, carpeta `/ (root)`. El archivo `.nojekyll` ya está, para que Pages no ignore las carpetas que empiezan con guion bajo.

Direcciones cuando esté activo:

- https://gustavovasconez-cpu.github.io/visor360/
- https://gustavovasconez-cpu.github.io/visor360/subir/
- https://gustavovasconez-cpu.github.io/visor360/subir/?client=demo
- https://gustavovasconez-cpu.github.io/visor360/viewer/?car=fortuner&client=demo
- https://gustavovasconez-cpu.github.io/visor360/galeria/?subasta=demo-subasta

Pages puede tardar unos minutos en mostrar un cambio de `clients.json`.
