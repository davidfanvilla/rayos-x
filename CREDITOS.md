# Créditos de Rayos X 3D

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution-Share Alike 2.1 Japan.

Las mallas del esqueleto, la cabeza, las manos y los órganos salvo el corazón y sus vasos inmediatos conservan la licencia [CC BY-SA 2.1 Japón](https://creativecommons.org/licenses/by-sa/2.1/jp/). Las adaptaciones de esas mallas se comparten bajo esa misma licencia.

- Esqueleto de BodyParts3D 3.0, convertido de STL y simplificado por [OrganUI Skeleton](https://github.com/organui/skeleton-3d/blob/main/public/models/ATTRIBUTION.md). Esta versión reagrupa por articulación, recupera la escala en milímetros y sustituye el cráneo por la versión de mayor detalle del espejo.
- Cráneo, mandíbula, cabeza y manos a partir de [X-ray Mirror de David Villafán](https://github.com/davidfanvilla/glitchAR/tree/main/xray-mirror), con anatomía BodyParts3D y el [atlas de la mano](https://github.com/olivercase/body_parts_3d_api). Se ajustaron los ejes de la cabeza. El visor refina los pliegues de la malla cerebral de X-Ray Mirror o, en su ausencia, de la copia simplificada. Se suavizaron las superficies de los órganos y se calculó su exposición a luz ambiental para el sombreado.
- Órganos torácicos y abdominales desde [BodyParts3D 3.0 en STL](https://github.com/Kevin-Mattheus-Moerman/BodyParts3D/tree/master/assets/BodyParts3D_data). Identificadores FMA 7333, 7337, 7383, 7370, 7371, 7394, 7409, 3784, 7197, 7148, 7196, 7204 y 7205.
- Corazón y vasos inmediatos de BodyParts3D 4.0, © The Database Center for Life Science, bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), vía [OrganUI Heart](https://github.com/organui/heart-3d/blob/main/public/models/ATTRIBUTION.md). Se agruparon las paredes ventriculares, las aurículas y los vasos sin añadir cavidades duplicadas.
- Se redujeron polígonos de órganos, se cuantizaron las posiciones en un sistema de referencia común y se preparó la proyección articulada. Los modelos son ilustrativos y la ubicación se estima a partir de la postura.

[Mitsuhashi et al., BodyParts3D, 2009](https://doi.org/10.1093/nar/gkn613) · [Archivo de datos](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html).

[Three.js](https://threejs.org/) r187, [licencia MIT](lib/THREE-LICENSE.txt). Seguimiento de postura, rostro y manos con [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe), Google, Apache 2.0.
