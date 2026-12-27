# Cuentos por el mundo · Dashboard

Panel local para llevar en un solo sitio todos los cuentos del canal **Cuentos por el mundo** (@cuentosxmundo) y sus publicaciones en TikTok, YouTube Shorts y YouTube: estado de cada cuento, textos para publicar (títulos, descripciones, capítulos, etiquetas, comentario fijado), fechas programadas y publicadas, enlaces y métricas.

Los datos se guardan en una base de datos **SQLite** en tu ordenador (`data/cuentosxmundo.sqlite`) y se pueden **importar y exportar en JSON**.

## Instalar y arrancar

Necesitas Node.js 18 o superior.

```bash
git clone https://github.com/lpmagdiel/cuentosxmundo-dasboard.git
cd cuentosxmundo-dasboard
npm install
npm run importar -- datos/inicial.json   # solo la primera vez: carga los cuentos que ya existen
npm start
```

Abre **http://localhost:4321**. Para usar otro puerto: `PORT=5000 npm start`. Para guardar la base de datos en otra ruta: `CXM_DB=/ruta/mi-base.sqlite npm start`.

## Qué hay en el panel

- **Resumen:** totales, vídeos listos sin publicar, próximas publicaciones, últimas publicadas, más vistos y notas (saldo de ElevenLabs…).
- **Estadísticas:** indicadores del canal, vistas por día, evolución, los 10 mejores vídeos, impresiones frente a retención, comparación por formato, publicaciones por semana y **proyección hacia la monetización** (horas y suscriptores según el crecimiento mensual que elijas). El botón **Importar estadísticas de YouTube** lee el ZIP o los CSV de YouTube Studio (Estadísticas → Modo avanzado → Contenido → periodo «Desde el principio» → descargar .csv) y empareja cada vídeo con su cuento por el enlace o el título. El botón **Importar estadísticas de TikTok** lee los archivos de TikTok Studio (Content, Overview y Followers, en CSV, Excel o ZIP) y empareja cada vídeo por el enlace, la descripción guardada o el nombre del cuento. Con **Subir todas las estadísticas** se eligen varios archivos de las dos plataformas a la vez y cada exportación se guarda con su fecha. Si una exportación no cubre todo el canal, solo se guardan sus vistas diarias. Abajo se pueden anotar mediciones a mano.
- **Cuentos:** tabla con todos los cuentos (O = Aprende con Tico, P = populares), filtros por serie, estado y texto. Cada fila muestra si está publicado en TikTok, Shorts y YouTube (✓ publicado, ⏱ programado).
- **Ficha de cada cuento:** datos del cuento y una pestaña por plataforma con sus textos (con botones «Copiar» y contador de caracteres), estado, fechas, enlace y métricas (vistas, me gusta, comentarios, compartidos, suscriptores ganados, retención).
- **Calendario:** todas las publicaciones con fecha, por meses. Lo programado con la fecha ya pasada sale marcado en rojo claro.
- **Importar / exportar:** sube o pega un JSON, o descarga una copia de todo.
- **Ajustes:** notas generales del canal (clave → valor).

Cuando un cuento está publicado en las tres plataformas, su estado pasa solo a «Publicado».

## Formato JSON

```jsonc
{
  "cuentos": [
    {
      "codigo": "O15",                     // obligatorio: O + número (Tico) o P + número (populares)
      "titulo": "Tico y los sonidos del jardín",  // obligatorio al crear
      "serie": "original",                 // original | popular (si falta, se deduce del código)
      "estado": "video",                   // idea | guion | voces | video | publicado
      "tema": "pájaro, abeja y rana",
      "origen": "", "estilo": "", "voces": "", "escenario": "",
      "dur_corto": "2:19", "dur_youtube": "6:23",
      "archivo_corto": "", "archivo_youtube": "",
      "portada_vertical": "", "portada_horizontal": "", "notas": "",
      "publicaciones": [
        {
          "plataforma": "youtube",         // tiktok | shorts | youtube
          "estado": "programado",          // pendiente | programado | publicado
          "titulo": "…", "descripcion": "…", "capitulos": "0:00 …",
          "etiquetas": "…", "comentario_fijado": "…", "portada": "…",
          "fecha_programada": "2026-12-26T10:00",
          "fecha_publicada": "2026-12-26",
          "url": "https://youtu.be/…",
          "metricas": [
            { "fecha": "2026-12-28", "vistas": 120, "me_gusta": 9, "comentarios": 0,
              "compartidos": 2, "suscriptores": 3, "retencion": 41.5,
              "horas": 6.2, "impresiones": 900, "ctr": 2.4 }
          ]
        }
      ]
    }
  ],
  "canal": [                             // datos del canal de YouTube, por fecha (opcional)
    { "fecha": "2026-12-28", "vistas_dia": 640, "vistas": 18000, "horas_largos": 210, "horas": 245,
      "suscriptores": 52, "impresiones": 400000, "ctr": 1.5 }
  ],
  "canal_tiktok": [                      // datos de la cuenta de TikTok, por fecha (opcional)
    { "fecha": "2026-12-28", "vistas_dia": 300, "visitas_perfil": 12, "me_gusta": 20, "comentarios": 1,
      "compartidos": 3, "seguidores": 80 }
  ],
  "ajustes": { "saldo_elevenlabs": "…" }
}
```

En `canal`, `vistas_dia` son las vistas de ese día; los demás datos son totales acumulados desde el inicio del canal. `horas_largos` son las horas de vídeos largos, las que cuentan para monetizar.

- **Fusionar** (por defecto): los cuentos se buscan por `codigo`, las publicaciones por plataforma y las métricas por fecha. Lo que existe se actualiza y lo nuevo se crea. Los campos que no vienen en el JSON no se tocan.
- **Reemplazar:** borra todo y carga solo el archivo.
- También se acepta una lista de cuentos sin envoltorio (`[ {...}, {...} ]`), un único cuento (`{ "codigo": … }`) y `publicaciones` como objeto por plataforma (`{ "tiktok": {...}, "youtube": {...} }`).
- Si un cuento tiene un error (falta el código, estado no válido…), se salta y se avisa; el resto se importa.

Desde la terminal:

```bash
npm run importar -- archivo.json              # fusionar
npm run importar -- archivo.json --reemplazar # reemplazar todo
```

## Pasar el antiguo panel de control a JSON

```bash
npm run panel-a-json -- "panel-de-control.md" "listado-cuentos.md" > datos/panel.json
npm run importar -- datos/panel.json
```

Lee las tablas de cuentos originales y populares y los textos de publicación («Nº 1 · …») del panel. Con `listado-cuentos.md` añade el origen de los cuentos populares y marca como «vídeo listo» los que están tachados en el listado.

## Datos incluidos

- `datos/inicial.json`: los cuentos O1–O22 y P1–P45, con los textos de publicación de O1–O22 y P1–P30. Úsalo en una instalación nueva.
- `datos/populares-textos.json`: solo los textos de publicación de P1–P30 (TikTok, Shorts y YouTube, con capítulos y duraciones reales cuando existen), sacados de los guiones del proyecto. Si ya importaste `inicial.json` antes de esta versión, importa este archivo (modo fusionar) para añadirlos.
- `datos/originales-o18-o22.json`: solo los cuentos de Tico O18–O22 (fichas y textos de publicación). Impórtalo en modo fusionar si ya tenías el dashboard.
- `datos/metricas-youtube-2026-12.json`: métricas reales de YouTube Studio para la pestaña Estadísticas (por vídeo y vistas diarias hasta el 11-12-2026; totales del canal del 11 y del 19-12-2026). Marca esos vídeos como publicados con su fecha. Impórtalo en modo fusionar.

## Cómo se calculan las proyecciones

Parten de la última medición del canal con `horas_largos`. El ritmo diario sale de comparar la última medición con la anterior de hace 5 días o más; ese ritmo crece cada mes el porcentaje elegido. Las horas que cuentan son las de los últimos 365 días y los suscriptores crecen en proporción a las horas vistas. Son escenarios, no predicciones. Las metas (8.000 horas y 1.000 suscriptores) se cambian en Ajustes con las claves `meta_horas` y `meta_suscriptores`. El cálculo está en `public/proyeccion.js`.

En P4, P9, P26 y P29 el guion no tenía texto de TikTok, y en P14, P20 y P25 no tenía título ni descripción de YouTube: se han propuesto a partir de la otra plataforma y lo indica la nota de cada cuento. Los títulos de YouTube de más de 100 caracteres se han acortado quitando el segmento del medio.

## API

Todo lo que hace el panel se puede hacer por HTTP (JSON):

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/api/resumen` | Totales y listas del resumen |
| GET | `/api/cuentos?serie=&estado=&q=` | Lista de cuentos |
| GET | `/api/cuentos/:codigo` | Un cuento con publicaciones y métricas |
| PUT | `/api/cuentos/:codigo` | Crea o actualiza un cuento |
| DELETE | `/api/cuentos/:codigo` | Borra un cuento (y sus publicaciones) |
| PUT | `/api/cuentos/:codigo/publicaciones/:plataforma` | Crea o actualiza una publicación |
| POST | `/api/publicaciones/:id/metricas` | Añade o sustituye la medición de una fecha |
| DELETE | `/api/metricas/:id` | Borra una medición |
| GET | `/api/estadisticas` | Datos de la pestaña Estadísticas |
| POST | `/api/importar-estadisticas` | Importa exportaciones de YouTube Studio y TikTok Studio (archivos en base64) |
| POST | `/api/canal` | Añade o actualiza los datos del canal de una fecha |
| DELETE | `/api/canal/:fecha` | Borra los datos del canal de una fecha |
| GET | `/api/calendario` | Publicaciones con fecha |
| GET/PUT | `/api/ajustes` | Ajustes generales |
| POST | `/api/importar?modo=fusionar\|reemplazar` | Importa un JSON |
| GET | `/api/exportar` | Descarga todo en JSON |

El servidor solo escucha en `127.0.0.1`, así que no es accesible desde otros equipos de la red.

## Pruebas

```bash
npm test
```
