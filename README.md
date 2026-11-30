# Visor 360

Demo local de un visor que deja girar un carro arrastrando con el dedo o el mouse.

## Cómo procesar un video

Necesitas Python 3 y FFmpeg. Desde esta carpeta:

```bash
python3 process.py input/carro.mp4 cars/fortuner --frames 36 --start 1.0 --end 22.6 --width 720 --mobile-width 640 --quality 80 --blur-plates
```

Si no pasas `--start` y `--end`, el script compara los cuadros del final con uno del inicio y trata de detectar dónde cierra el giro. El final es exclusivo: el último cuadro no se incluye para que el loop no se trabe en un frente repetido.

`--width` por defecto es 1280, pero este video (grabado en un teléfono) queda en 720×1280 al enderezarlo, así que no se agranda. Por eso en el demo usamos 720 para escritorio y 640 para el celular.

## Cómo agregar otro carro

1. Pon el video en `input/`.
2. Corre el script hacia una carpeta nueva, por ejemplo `cars/corolla`.
3. Abre el visor con `viewer/?car=corolla&client=demo`.

El visor lee `cars/<id>/manifest.json` y las fotos en `frames/`.

El recorte de esta versión es simple: se escala el cuadro entero, centrado. El video va a pulso y al final la cámara se acerca un poco, así que el giro no cierra perfecto. Centrar el carro automático o estabilizar la toma quedaría para una siguiente versión.

Si quieres ocultar las placas de otro carro, edita la lista `PLATE_BOXES` al inicio de `process.py` (una caja por tramo de tiempo, en el cuadro ya rotado) y vuelve a correr el script con `--blur-plates`.

## Cómo apagar un cliente

Edita `clients.json` y pon `"active": false` en ese cliente. El visor pide ese archivo sin caché. Si el cliente no existe o está apagado, muestra “Vista 360 no disponible” y no carga el carro.

Para probarlo: `viewer/?car=fortuner&client=inactivo`.

## Cómo ver el demo

```bash
python3 -m http.server 8765
```

Abre http://127.0.0.1:8765/viewer/?car=fortuner&client=demo

O abre http://127.0.0.1:8765/embed.html para ver el ejemplo del iframe.

## Cómo publicarlo en GitHub Pages

En el repositorio: **Settings → Pages**. En **Build and deployment** elige **Deploy from a branch**. Rama **main**, carpeta **/ (root)**, y Save.

Para publicar un cambio, haz commit y push a `main`. Pages vuelve a generar el sitio solo.

Cuando esté activo, las direcciones son:

- Visor: https://gustavovasconez-cpu.github.io/visor360/viewer/?car=fortuner&client=demo
- Cliente apagado: https://gustavovasconez-cpu.github.io/visor360/viewer/?car=fortuner&client=inactivo
- Ejemplo del iframe: https://gustavovasconez-cpu.github.io/visor360/embed.html

Si editas `clients.json` para encender o apagar un cliente, el visor pide ese archivo sin usar la caché del navegador. Aun así, GitHub Pages puede tardar unos 10 minutos en mostrar el cambio, porque guarda los archivos en su propia caché.

Demo en vivo: https://gustavovasconez-cpu.github.io/visor360/viewer/?car=fortuner&client=demo
