# Rayos X 3D · David Villafán

[Explorar el cuerpo completo](https://davidfanvilla.github.io/rayos-x/#cuerpo)

En [Cerebro](https://davidfanvilla.github.io/rayos-x/#cerebro) puedes girar la corteza, el cerebelo y el tronco encefálico juntos. En [Órganos](https://davidfanvilla.github.io/rayos-x/#organos) se muestran el tórax y el abdomen sin el esqueleto. Ambas vistas admiten zoom, paletas y grabación. Para volver a ver las capas superpuestas, elige Cráneo, Tórax o Cuerpo completo.

El visor usa la malla de cabeza de X-Ray Mirror si ambos proyectos están en el mismo servidor. Si no se encuentra, carga la versión incluida en este proyecto. La iluminación de los pliegues se calcula una vez en el dispositivo.

Arrastra el modelo para girarlo. Selecciona una región para acercarte o usa los controles de zoom. La vista inicial funciona sin dar acceso a la cámara.

Al activar la cámara, la primera vista conserva el video con efectos, puntos de postura, recuadros, rostro pixelado, glitch RGB, escáner, contorno, mapa de color y modo automático. La segunda vista muestra el modelo 3D articulado con seis paletas. Usa el botón central para ajustar las capas y guardar una foto de ambas vistas.

- **Encuadre completo** muestra la imagen completa de la cámara para que quepan cabeza y pies. Desactívalo para llenar los paneles.
- **Espejo** conserva el entorno de la cámara. Desactívalo para aislar la radiografía.
- **Datos** muestra cuadrícula, etiquetas y los puntos que hayas activado.
- **Apagar cámara** libera el video y regresa al visor 3D.

## Grabar video

Elige **Vertical 9:16** (720 × 1280) u **Horizontal 16:9** (1280 × 720). **Automático** toma la orientación de la ventana al empezar. El formato se mantiene hasta detener la grabación.

- **Grabar modelo** guarda el visor 3D mientras lo giras, cambias de región o ajustas los efectos.
- Con la cámara activa, **Grabar** guarda las dos vistas sin los controles. En vertical, la cámara va arriba y la radiografía abajo. En horizontal, la cámara va a la izquierda.
- El micrófono empieza apagado. Actívalo antes de grabar si quieres incluir sonido.
- Pulsa **Detener** para revisar el video y descargarlo. **Compartir** aparece si el dispositivo permite compartir el archivo. Se intenta MP4 primero y se utiliza WebM si es necesario.
- Mantén la pestaña visible. Si la ocultas, la grabación se detiene. Guarda el video antes de grabar otro, recargar o cerrar la página. Los videos se mantienen en la memoria del navegador y no se envían a un servidor.

## Funcionamiento

Los modelos anatómicos son de referencia. El seguimiento estima la colocación, el giro y la escala. La oclusión, la poca luz o una persona fuera del cuadro pueden producir desajustes. Es una simulación visual sin uso médico.

La aplicación es estática. Sirve la carpeta por HTTPS o en localhost. Los fotogramas se procesan localmente. Se requiere conexión para descargar MediaPipe y sus modelos al activar la cámara. Se usa WebGL 2 o una proyección por CPU de las mismas mallas en dispositivos sin WebGL 2. El rendimiento depende del equipo.

[Fuentes y licencias de las mallas](CREDITOS.md)
