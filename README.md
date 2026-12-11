# Rayos X 3D · David Villafán

[Explorar el cuerpo completo](https://davidfanvilla.github.io/rayos-x/#cuerpo)

Arrastra el modelo para girarlo. Selecciona una región para acercarte o usa los controles de zoom. La vista inicial funciona sin dar acceso a la cámara.

Al activar la cámara, la primera vista conserva el video con efectos, puntos de postura, recuadros, rostro pixelado, glitch RGB, escáner, contorno, mapa de color y modo automático. La segunda vista muestra el modelo 3D articulado con seis paletas. Usa el botón central para ajustar las capas y guardar una foto de ambas vistas.

- **Encuadre completo** muestra la imagen completa de la cámara para que quepan cabeza y pies. Desactívalo para llenar los paneles.
- **Espejo** conserva el entorno de la cámara. Desactívalo para aislar la radiografía.
- **Datos** muestra cuadrícula, etiquetas y los puntos que hayas activado.
- **Apagar cámara** libera el video y regresa al visor 3D.

Los modelos anatómicos son de referencia. El seguimiento estima la colocación, el giro y la escala. La oclusión, la poca luz o una persona fuera del cuadro pueden producir desajustes. Es una simulación visual sin uso médico.

La aplicación es estática. Sirve la carpeta por HTTPS o en localhost. Los fotogramas se procesan localmente. Se requiere conexión para descargar MediaPipe y sus modelos al activar la cámara. Se usa WebGL 2 o una proyección por CPU de las mismas mallas en dispositivos sin WebGL 2. El rendimiento depende del equipo.

[Fuentes y licencias de las mallas](CREDITOS.md)
